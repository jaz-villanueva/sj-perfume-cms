"""Builds the sample forecast data that the Forecasts page shows in sample mode.

Synthetic, seeded weekly history for the five sample products (the same SKUs as the Sales and
Reports samples) runs through the real pipeline. The output is written as JSON to
frontend/src/features/forecasts/forecastSample.json. The history is not client data.

Run from the forecasting folder:
    .venv\\Scripts\\python.exe scripts\\build_sample_forecasts.py
"""

from __future__ import annotations

import json
import math
import tempfile
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

from sjpt_forecasting.pipeline import run_pipeline

ROOT = Path(__file__).resolve().parents[2]
OUT_JSON = ROOT / "frontend" / "src" / "features" / "forecasts" / "forecastSample.json"

AS_OF_WEEK = date(2026, 11, 23)  # Monday of week 11
GENERATED_AT = "2026-11-24T06:00:00Z"
HISTORY_WEEKS = 26
SEED = 20261124

# sku, name, retail price (pesos, from the Sales sample), on hand, reorder level
PRODUCTS = [
    ("SJ-000101", "Rose Velvet Eau de Parfum", 850, 24, 5),
    ("SJ-000102", "Ocean Breeze Eau de Toilette", 1200, 15, 5),
    ("SJ-000103", "Vanilla Musk Eau de Parfum", 550, 3, 5),
    ("SJ-000104", "Citrus Bloom Body Mist", 350, 40, 5),
    ("SJ-000105", "Oud Noir Extrait", 1850, 0, 5),
]


def weekly_history(sku: str, rng: np.random.Generator) -> list[int]:
    """Weekly units, oldest first. Each profile shows one thing the page must make visible."""
    weeks = list(range(HISTORY_WEEKS))
    if sku == "SJ-000101":  # steady, slight upward trend
        return [int(rng.poisson(4 + 0.06 * t)) for t in weeks]
    if sku == "SJ-000102":  # seasonal swing
        return [int(rng.poisson(max(0.5, 6 + 2 * math.sin(2 * math.pi * t / 13)))) for t in weeks]
    if sku == "SJ-000103":  # sparse: many zero weeks, so low confidence
        return [0 if rng.random() < 0.4 else int(rng.poisson(1.2)) for t in weeks]
    if sku == "SJ-000104":  # rising demand, with one one-off spike
        series = [int(rng.poisson(9 + 0.1 * t)) for t in weeks]
        series[HISTORY_WEEKS - 14] = 40
        return series
    if sku == "SJ-000105":  # new product: only 10 weeks of history, so low confidence
        return [int(rng.poisson(2)) for _ in range(10)]
    raise ValueError(f"no profile for {sku}")


def write_inputs(folder: Path, rng: np.random.Generator) -> tuple[Path, Path]:
    sales_rows = []
    for sku, _name, price, _on_hand, _reorder in PRODUCTS:
        units = weekly_history(sku, rng)
        first_week = AS_OF_WEEK - timedelta(weeks=len(units) - 1)
        for i, value in enumerate(units):
            week = first_week + timedelta(weeks=i)
            sales_rows.append(
                {"sku": sku, "week_start": week.isoformat(), "units": value, "revenue": value * price}
            )
    sales_path = folder / "sales.csv"
    pd.DataFrame(sales_rows).to_csv(sales_path, index=False)

    on_hand_path = folder / "on_hand.csv"
    pd.DataFrame(
        [
            {"sku": sku, "on_hand_units": on_hand, "reorder_level": reorder}
            for sku, _name, _price, on_hand, reorder in PRODUCTS
        ]
    ).to_csv(on_hand_path, index=False)
    return sales_path, on_hand_path


def clean(value):
    """NaN and missing values become null in the JSON. Numpy scalars become plain Python values."""
    if value is None:
        return None
    if isinstance(value, float) and math.isnan(value):
        return None
    if isinstance(value, (np.bool_,)):
        return bool(value)
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (np.floating,)):
        return None if math.isnan(float(value)) else float(value)
    return value


def main() -> None:
    rng = np.random.default_rng(SEED)
    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        sales_path, on_hand_path = write_inputs(tmp_dir, rng)
        result = run_pipeline(
            sales_path, on_hand_path, tmp_dir / "out", generated_at=GENERATED_AT
        )
        forecasts = pd.read_csv(result.forecasts_path, dtype={"sku": str})
        backtest = pd.read_csv(result.backtest_path, dtype={"sku": str})
        reorder = pd.read_csv(result.reorder_path, dtype={"sku": str})

    names = {sku: name for sku, name, _price, _on_hand, _reorder in PRODUCTS}
    products = [
        {"sku": sku, "name": name, "onHand": on_hand, "reorderLevel": reorder_level}
        for sku, name, _price, on_hand, reorder_level in PRODUCTS
    ]

    forecast_by_sku: dict[str, dict] = {}
    for sku, group in forecasts.groupby("sku", sort=True):
        first = group.iloc[0]
        forecast_by_sku[sku] = {
            "method": clean(first["method"]),
            "lowConfidence": clean(first["low_confidence"]),
            "limitations": clean(first["limitations"]),
            "weeks": [
                {"weekStart": row["week_start"], "units": clean(float(row["forecast_units"]))}
                for _, row in group.iterrows()
            ],
        }

    reorder_rows = [
        {
            "sku": clean(row["sku"]),
            "name": names.get(row["sku"], ""),
            "method": clean(row["method"]),
            "leadTimeWeeks": clean(row["lead_time_weeks"]),
            "onHandUnits": clean(row["on_hand_units"]),
            "reorderLevel": clean(row["reorder_level"]),
            "forecastLeadTimeUnits": clean(row["forecast_lead_time_units"]),
            "projectedStockUnits": clean(row["projected_stock_units"]),
            "suggestedOrderUnits": clean(row["suggested_order_units"]),
            "forecastWeeksUsed": clean(row["forecast_weeks_used"]),
            "lowConfidence": clean(row["low_confidence"]),
            "reason": clean(row["reason"]),
            "label": clean(row["label"]),
        }
        for _, row in reorder.iterrows()
    ]

    backtest_rows = [
        {
            "sku": clean(row["sku"]),
            "candidate": clean(row["candidate"]),
            "evalWeeks": clean(row["eval_weeks"]),
            "mae": clean(row["mae"]),
            "wape": clean(row["wape"]),
            "mase": clean(row["mase"]),
            "selected": clean(row["selected"]),
            "selectionBasis": clean(row["selection_basis"]),
        }
        for _, row in backtest.iterrows()
    ]

    payload = {
        "sample": True,
        "dataNote": "Synthetic weekly history for the five sample products, seeded so it can be reproduced. Not client data.",
        "generatedAt": result.generated_at,
        "asOfWeek": result.as_of_week.isoformat(),
        "horizonWeeks": result.horizon_weeks,
        "leadTimeWeeks": result.lead_time_weeks,
        "methodCounts": result.method_counts,
        "basisCounts": result.basis_counts,
        "products": products,
        "forecasts": forecast_by_sku,
        "reorder": reorder_rows,
        "backtest": backtest_rows,
    }

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {OUT_JSON}")
    print(f"products: {len(products)}, forecast rows: {len(forecasts)}, reorder rows: {len(reorder_rows)}")


if __name__ == "__main__":
    main()

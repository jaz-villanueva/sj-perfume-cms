"""Run the forecasting pipeline on two CSV files and write three output files.

Everything is computed in memory first. Files are written only once every
step has succeeded, so a failed run leaves no partial outputs. The pipeline
reads and writes local files only. It does no database I/O and makes no network
calls.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Mapping

import numpy as np
import pandas as pd

from sjpt_forecasting.backtest import (
    CandidateScore,
    MethodChoice,
    backtest_product,
    choose_methods,
)
from sjpt_forecasting.config import DEFAULT_LEAD_TIME_WEEKS, HORIZON_WEEKS
from sjpt_forecasting.forecast import build_forecasts, forecast_frame
from sjpt_forecasting.loader import load_on_hand_csv, load_sales_csv
from sjpt_forecasting.reorder import reorder_suggestions

FORECASTS_FILE = "forecasts.csv"
BACKTEST_FILE = "backtest.csv"
REORDER_FILE = "reorder_suggestions.csv"

BACKTEST_COLUMNS = (
    "sku",
    "candidate",
    "eval_weeks",
    "mae",
    "wape",
    "mase",
    "selected",
    "selection_basis",
)


@dataclass(frozen=True)
class PipelineResult:
    """Paths and a summary of one pipeline run."""

    forecasts_path: Path
    backtest_path: Path
    reorder_path: Path
    as_of_week: date
    horizon_weeks: int
    lead_time_weeks: int
    generated_at: str
    method_counts: dict[str, int]
    basis_counts: dict[str, int]
    low_confidence_skus: tuple[str, ...]
    skus_without_on_hand: tuple[str, ...]
    skus_without_sales: tuple[str, ...]


def utc_timestamp(now: datetime | None = None) -> str:
    """Current time as an ISO 8601 UTC string, for example 2026-11-20T03:00:00Z."""
    moment = now if now is not None else datetime.now(timezone.utc)
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def backtest_frame(
    scores_by_sku: Mapping[str, list[CandidateScore]],
    choices: Mapping[str, MethodChoice],
) -> pd.DataFrame:
    """One row per product and candidate, with the chosen candidate flagged."""
    rows = []
    for sku in sorted(scores_by_sku):
        choice = choices[sku]
        for score in scores_by_sku[sku]:
            rows.append(
                {
                    "sku": sku,
                    "candidate": score.candidate,
                    "eval_weeks": score.eval_weeks,
                    "mae": _round_or_blank(score.mae, 3),
                    "wape": _round_or_blank(score.wape, 4),
                    "mase": _round_or_blank(score.mase, 4),
                    "selected": score.candidate == choice.method,
                    "selection_basis": choice.basis,
                }
            )
    return pd.DataFrame(rows, columns=list(BACKTEST_COLUMNS))


def _round_or_blank(value: float, digits: int) -> float | None:
    return round(float(value), digits) if np.isfinite(value) else None


def run_pipeline(
    sales_csv_path: str | Path,
    on_hand_csv_path: str | Path,
    out_dir: str | Path,
    *,
    lead_time_weeks: int = DEFAULT_LEAD_TIME_WEEKS,
    horizon_weeks: int = HORIZON_WEEKS,
    generated_at: str | None = None,
) -> PipelineResult:
    """Validate inputs, run the backtest, forecast and reorder steps, and write outputs.

    Writes ``forecasts.csv``, ``backtest.csv`` and ``reorder_suggestions.csv``
    into ``out_dir``, which is created if missing. Raises InputDataError for bad
    input files and ValueError for bad settings.
    """
    stamp = generated_at if generated_at is not None else utc_timestamp()

    history = load_sales_csv(sales_csv_path)
    stock = load_on_hand_csv(on_hand_csv_path)

    scores = {
        sku: backtest_product(sku, product.units) for sku, product in history.products.items()
    }
    history_weeks = {sku: product.n_weeks for sku, product in history.products.items()}
    choices = choose_methods(scores, history_weeks)
    forecasts = build_forecasts(history, choices, horizon_weeks)

    forecast_df = forecast_frame(forecasts, stamp, horizon_weeks)
    backtest_df = backtest_frame(scores, choices)
    reorder_df = reorder_suggestions(forecasts, stock, lead_time_weeks, stamp)

    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    forecasts_path = out / FORECASTS_FILE
    backtest_path = out / BACKTEST_FILE
    reorder_path = out / REORDER_FILE
    forecast_df.to_csv(forecasts_path, index=False, float_format="%.1f", lineterminator="\n")
    backtest_df.to_csv(backtest_path, index=False, lineterminator="\n")
    reorder_df.to_csv(reorder_path, index=False, lineterminator="\n")

    return PipelineResult(
        forecasts_path=forecasts_path,
        backtest_path=backtest_path,
        reorder_path=reorder_path,
        as_of_week=history.as_of_week,
        horizon_weeks=horizon_weeks,
        lead_time_weeks=lead_time_weeks,
        generated_at=stamp,
        method_counts=dict(sorted(Counter(choice.method for choice in choices.values()).items())),
        basis_counts=dict(sorted(Counter(choice.basis for choice in choices.values()).items())),
        low_confidence_skus=tuple(
            sku for sku, product in forecasts.items() if product.quality.low_confidence
        ),
        skus_without_on_hand=tuple(sorted(sku for sku in forecasts if sku not in stock)),
        skus_without_sales=tuple(sorted(sku for sku in stock if sku not in history.products)),
    )

"""Shapes the nightly job's data (FR-14, FR-15, NFR-11, NFR-12).

The functions here turn database rows into the CSV files the pipeline reads, and the pipeline's
output files into rows for the forecast tables (supabase/drafts/forecast_tables.sql). They open no
connection. save_forecast_run writes through a connection that the caller opened.
"""

from __future__ import annotations

import csv
import json
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path

from sjpt_forecasting.pipeline import PipelineResult

# Shown with every stored run, so the page can say what the numbers are based on (NFR-11).
DATA_NOTE = (
    "Estimates from past weekly sales. The model is the default selection until the client's "
    "sales history has been reviewed (SRS section 5). Advisory only: nothing is ordered."
)

SALES_HEADER = ("sku", "week_start", "units")
STOCK_HEADER = ("sku", "on_hand_units", "reorder_level")


@dataclass(frozen=True)
class RunRecords:
    """Rows for the four forecast tables, in column order (without run_id)."""

    run: tuple
    forecasts: list[tuple]
    reorder: list[tuple]
    backtests: list[tuple]


def write_sales_csv(rows: Iterable[tuple[str, date, int]], path: Path) -> None:
    """Weekly units per product, as the pipeline's sales file expects."""
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(SALES_HEADER)
        for sku, week_start, units in rows:
            writer.writerow([sku, week_start.isoformat(), int(units)])


def write_stock_csv(rows: Iterable[tuple[str, int, int]], path: Path) -> None:
    """Units on hand and reorder level per product, as the pipeline's stock file expects."""
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(STOCK_HEADER)
        for sku, on_hand, reorder_level in rows:
            writer.writerow([sku, int(on_hand), int(reorder_level)])


def _read_csv(path: str | Path) -> list[dict[str, str]]:
    with open(path, newline="", encoding="utf-8") as handle:
        return list(csv.DictReader(handle))


def _text_or_none(value: str) -> str | None:
    return value if value.strip() != "" else None


def _float_or_none(value: str) -> float | None:
    return float(value) if value.strip() != "" else None


def _int_or_none(value: str) -> int | None:
    return int(float(value)) if value.strip() != "" else None


def _bool(value: str) -> bool:
    return value.strip().lower() == "true"


def _timestamp(text: str) -> datetime:
    # The pipeline writes UTC with a trailing Z, which fromisoformat reads after the swap below.
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


def run_records(result: PipelineResult) -> RunRecords:
    """Turns one pipeline run (its output files) into rows for the forecast tables."""
    forecasts = [
        (
            row["sku"],
            date.fromisoformat(row["week_start"]),
            float(row["forecast_units"]),
            row["method"],
            _bool(row["low_confidence"]),
            _text_or_none(row["limitations"]),
        )
        for row in _read_csv(result.forecasts_path)
    ]
    reorder = [
        (
            row["sku"],
            row["method"],
            int(row["lead_time_weeks"]),
            int(float(row["on_hand_units"])),
            int(float(row["reorder_level"])),
            _float_or_none(row["forecast_lead_time_units"]),
            _float_or_none(row["projected_stock_units"]),
            _float_or_none(row["suggested_order_units"]),
            _text_or_none(row["forecast_weeks_used"]),
            _bool(row["low_confidence"]),
            row["reason"],
            row["label"],
        )
        for row in _read_csv(result.reorder_path)
    ]
    backtests = [
        (
            row["sku"],
            row["candidate"],
            _int_or_none(row["eval_weeks"]),
            _float_or_none(row["mae"]),
            _float_or_none(row["wape"]),
            _float_or_none(row["mase"]),
            _bool(row["selected"]),
            _text_or_none(row["selection_basis"]),
        )
        for row in _read_csv(result.backtest_path)
    ]
    run = (
        _timestamp(result.generated_at),
        result.as_of_week,
        result.horizon_weeks,
        result.lead_time_weeks,
        json.dumps({key: int(value) for key, value in result.method_counts.items()}),
        json.dumps({key: int(value) for key, value in result.basis_counts.items()}),
        DATA_NOTE,
    )
    return RunRecords(run=run, forecasts=forecasts, reorder=reorder, backtests=backtests)


_INSERT_RUN = """
    insert into public.forecast_runs
      (generated_at, as_of_week, horizon_weeks, lead_time_weeks, method_counts, basis_counts, data_note)
    values (%s, %s, %s, %s, %s::jsonb, %s::jsonb, %s)
    returning id
"""
_INSERT_FORECAST = """
    insert into public.forecasts (run_id, sku, week_start, units, method, low_confidence, limitations)
    values (%s, %s, %s, %s, %s, %s, %s)
"""
_INSERT_REORDER = """
    insert into public.reorder_suggestions
      (run_id, sku, method, lead_time_weeks, on_hand_units, reorder_level, forecast_lead_time_units,
       projected_stock_units, suggested_order_units, forecast_weeks_used, low_confidence, reason, label)
    values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
"""
_INSERT_BACKTEST = """
    insert into public.forecast_backtests
      (run_id, sku, candidate, eval_weeks, mae, wape, mase, selected, selection_basis)
    values (%s, %s, %s, %s, %s, %s, %s, %s, %s)
"""


def save_forecast_run(conn, records: RunRecords) -> int:
    """Stores one run and its rows in a single transaction. Returns the new run id.

    `conn` is an open connection (psycopg 3 or a compatible object with transaction() and cursor()).
    Nothing is stored if any insert fails.
    """
    with conn.transaction():
        cursor = conn.cursor()
        cursor.execute(_INSERT_RUN, records.run)
        run_id = cursor.fetchone()[0]
        cursor.executemany(_INSERT_FORECAST, [(run_id, *row) for row in records.forecasts])
        cursor.executemany(_INSERT_REORDER, [(run_id, *row) for row in records.reorder])
        cursor.executemany(_INSERT_BACKTEST, [(run_id, *row) for row in records.backtests])
    return run_id

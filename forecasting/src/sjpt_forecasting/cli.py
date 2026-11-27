"""Command-line entry point: ``python -m sjpt_forecasting``."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from sjpt_forecasting.config import DEFAULT_LEAD_TIME_WEEKS, MIN_HISTORY_WEEKS
from sjpt_forecasting.loader import InputDataError
from sjpt_forecasting.pipeline import run_pipeline


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m sjpt_forecasting",
        description=(
            "Build weekly demand forecasts, a backtest and advisory reorder suggestions "
            "from local CSV files. Nothing is written to a database or sent anywhere."
        ),
    )
    parser.add_argument(
        "--sales",
        required=True,
        type=Path,
        help="weekly sales CSV with columns sku, week_start (Monday, YYYY-MM-DD), units; optional revenue",
    )
    parser.add_argument(
        "--on-hand",
        required=True,
        type=Path,
        help="on-hand CSV with columns sku, on_hand_units, reorder_level",
    )
    parser.add_argument(
        "--out-dir",
        required=True,
        type=Path,
        help="folder for forecasts.csv, backtest.csv and reorder_suggestions.csv (created if missing)",
    )
    parser.add_argument(
        "--lead-time-weeks",
        type=int,
        default=DEFAULT_LEAD_TIME_WEEKS,
        help=f"supplier lead time in weeks for reorder suggestions (default: {DEFAULT_LEAD_TIME_WEEKS})",
    )
    return parser


def _format_counts(counts: dict[str, int]) -> str:
    return ", ".join(f"{name}={count}" for name, count in counts.items()) or "none"


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        result = run_pipeline(
            args.sales,
            args.on_hand,
            args.out_dir,
            lead_time_weeks=args.lead_time_weeks,
        )
    except InputDataError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    except (ValueError, OSError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    print(f"Wrote {result.forecasts_path}")
    print(f"Wrote {result.backtest_path}")
    print(f"Wrote {result.reorder_path}")
    print(f"As-of week: {result.as_of_week.isoformat()}; horizon: {result.horizon_weeks} weeks; "
          f"lead time: {result.lead_time_weeks} weeks; generated: {result.generated_at}")
    print(f"Methods: {_format_counts(result.method_counts)}")
    print(f"Selection basis: {_format_counts(result.basis_counts)} "
          f"(products with at least {MIN_HISTORY_WEEKS} weeks use their own backtest)")
    print(f"Low-confidence products: {len(result.low_confidence_skus)}")
    if result.skus_without_on_hand:
        print(f"Products with no on-hand record (no reorder suggestion): {len(result.skus_without_on_hand)}")
    if result.skus_without_sales:
        print(f"On-hand SKUs with no sales history (not forecast): {len(result.skus_without_sales)}")
    print("Method choice is a default pending the client data review (SRS section 5). "
          "Reorder suggestions are advisory only.")
    return 0

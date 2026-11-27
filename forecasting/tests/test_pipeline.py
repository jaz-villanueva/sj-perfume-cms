"""End-to-end pipeline on synthetic CSV files, and the command-line entry point."""

from __future__ import annotations

import re
import subprocess
import sys

import pandas as pd
import pytest

from sjpt_forecasting.cli import main
from sjpt_forecasting.loader import InputDataError
from sjpt_forecasting.pipeline import run_pipeline
from synthetic import ON_HAND_HEADER, SALES_HEADER, synthetic_on_hand_rows, synthetic_sales_rows, week

GENERATED = "2026-11-20T03:00:00Z"

FORECAST_COLUMNS = [
    "sku",
    "week_start",
    "forecast_units",
    "method",
    "generated_at",
    "horizon_weeks",
    "label",
    "low_confidence",
    "limitations",
]
BACKTEST_COLUMNS = ["sku", "candidate", "eval_weeks", "mae", "wape", "mase", "selected", "selection_basis"]
REORDER_COLUMNS = [
    "sku",
    "method",
    "lead_time_weeks",
    "on_hand_units",
    "reorder_level",
    "forecast_lead_time_units",
    "projected_stock_units",
    "suggested_order_units",
    "forecast_weeks_used",
    "low_confidence",
    "reason",
    "generated_at",
    "label",
]
OUTPUT_FILES = {"forecasts.csv", "backtest.csv", "reorder_suggestions.csv"}


@pytest.fixture
def synthetic_inputs(write_csv):
    sales = write_csv("sales.csv", SALES_HEADER, synthetic_sales_rows())
    on_hand = write_csv("on_hand.csv", ON_HAND_HEADER, synthetic_on_hand_rows())
    return sales, on_hand


def test_end_to_end_run_writes_the_three_outputs_with_the_specified_columns(synthetic_inputs, tmp_path):
    sales, on_hand = synthetic_inputs
    out = tmp_path / "out"
    result = run_pipeline(sales, on_hand, out, generated_at=GENERATED)

    assert {path.name for path in out.iterdir()} == OUTPUT_FILES
    assert result.as_of_week == week(25)

    forecasts = pd.read_csv(result.forecasts_path, dtype={"sku": str})
    assert list(forecasts.columns) == FORECAST_COLUMNS
    assert len(forecasts) == 5 * 8
    assert set(forecasts["label"]) == {"estimate"}
    assert set(forecasts["horizon_weeks"]) == {8}
    assert set(forecasts["generated_at"]) == {GENERATED}
    assert (forecasts["forecast_units"] >= 0).all()
    assert forecasts["limitations"].str.contains("SRS section 5").all()

    first_forecast_week = week(26).isoformat()
    assert first_forecast_week in set(forecasts["week_start"])
    assert set(forecasts["week_start"]) == {week(25 + step).isoformat() for step in range(1, 9)}

    backtest = pd.read_csv(result.backtest_path, dtype={"sku": str})
    assert list(backtest.columns) == BACKTEST_COLUMNS
    assert len(backtest) == 5 * 4
    assert backtest.groupby("sku")["selected"].sum().eq(1).all()

    reorder = pd.read_csv(result.reorder_path, dtype={"sku": str})
    assert list(reorder.columns) == REORDER_COLUMNS
    assert set(reorder["label"]) == {"advisory"}


def test_flags_and_selection_bases_follow_the_rules_for_the_synthetic_products(synthetic_inputs, tmp_path):
    sales, on_hand = synthetic_inputs
    result = run_pipeline(sales, on_hand, tmp_path / "out", generated_at=GENERATED)

    forecasts = pd.read_csv(result.forecasts_path, dtype={"sku": str})
    low = forecasts.groupby("sku")["low_confidence"].first().to_dict()
    assert low == {"PERF-A": False, "PERF-B": False, "PERF-C": True, "PERF-D": True, "PERF-E": True}
    assert set(result.low_confidence_skus) == {"PERF-C", "PERF-D", "PERF-E"}

    backtest = pd.read_csv(result.backtest_path, dtype={"sku": str})
    basis = backtest.groupby("sku")["selection_basis"].first().to_dict()
    assert basis["PERF-C"] == "pooled_short_history"
    for sku in ("PERF-A", "PERF-B", "PERF-D", "PERF-E"):
        assert basis[sku] == "product_backtest"
    assert backtest.loc[backtest["sku"] == "PERF-C", "eval_weeks"].eq(2).all()

    assert result.skus_without_on_hand == ("PERF-C",)
    assert result.skus_without_sales == ("PERF-ZZZ",)


def test_reorder_file_reports_missing_on_hand_as_blank_and_keeps_others(synthetic_inputs, tmp_path):
    sales, on_hand = synthetic_inputs
    result = run_pipeline(sales, on_hand, tmp_path / "out", generated_at=GENERATED, lead_time_weeks=2)

    reorder = pd.read_csv(result.reorder_path, dtype={"sku": str, "suggested_order_units": "Int64"})
    assert list(reorder["sku"]) == ["PERF-A", "PERF-B", "PERF-C", "PERF-D", "PERF-E"]
    missing = reorder.set_index("sku").loc["PERF-C"]
    assert pd.isna(missing["suggested_order_units"])
    assert "No on-hand record" in missing["reason"]

    present = reorder.dropna(subset=["suggested_order_units"])
    assert (present["suggested_order_units"] >= 0).all()
    assert (present["lead_time_weeks"] == 2).all()
    assert present["reason"].str.len().gt(0).all()
    assert present["forecast_weeks_used"].str.count(";").eq(1).all()
    assert set(reorder["generated_at"]) == {GENERATED}


def test_the_same_inputs_give_identical_outputs(synthetic_inputs, tmp_path):
    sales, on_hand = synthetic_inputs
    first = run_pipeline(sales, on_hand, tmp_path / "first", generated_at=GENERATED)
    second = run_pipeline(sales, on_hand, tmp_path / "second", generated_at=GENERATED)

    for name in OUTPUT_FILES:
        assert (tmp_path / "first" / name).read_bytes() == (tmp_path / "second" / name).read_bytes()
    assert first.method_counts == second.method_counts


def test_generated_at_defaults_to_a_utc_iso_timestamp(synthetic_inputs, tmp_path):
    sales, on_hand = synthetic_inputs
    result = run_pipeline(sales, on_hand, tmp_path / "out")

    assert re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", result.generated_at)


def test_bad_sales_file_raises_and_writes_nothing(write_csv, synthetic_inputs, tmp_path):
    _, on_hand = synthetic_inputs
    bad = write_csv("bad.csv", SALES_HEADER, [["PERF-A", "2026-01-06", "4"]])
    out = tmp_path / "out"

    with pytest.raises(InputDataError):
        run_pipeline(bad, on_hand, out, generated_at=GENERATED)
    assert not out.exists()


def test_invalid_lead_time_raises_before_any_output_is_written(synthetic_inputs, tmp_path):
    sales, on_hand = synthetic_inputs
    out = tmp_path / "out"

    with pytest.raises(ValueError, match="lead_time_weeks"):
        run_pipeline(sales, on_hand, out, lead_time_weeks=9, generated_at=GENERATED)
    assert not out.exists()


def test_cli_run_prints_a_summary_and_exits_zero(synthetic_inputs, tmp_path, capsys):
    sales, on_hand = synthetic_inputs
    out = tmp_path / "out"

    code = main(["--sales", str(sales), "--on-hand", str(on_hand), "--out-dir", str(out)])
    captured = capsys.readouterr()

    assert code == 0
    assert {path.name for path in out.iterdir()} == OUTPUT_FILES
    assert "Low-confidence products: 3" in captured.out
    assert "SRS section 5" in captured.out
    assert "advisory only" in captured.out


def test_cli_reports_input_errors_on_stderr_with_exit_code_two(write_csv, synthetic_inputs, tmp_path, capsys):
    _, on_hand = synthetic_inputs
    bad = write_csv("bad.csv", SALES_HEADER, [["PERF-A", week(0).isoformat(), "-2"]])

    code = main(["--sales", str(bad), "--on-hand", str(on_hand), "--out-dir", str(tmp_path / "out")])
    captured = capsys.readouterr()

    assert code == 2
    assert "line 2: units must be non-negative (got -2)" in captured.err


def test_cli_rejects_an_out_of_range_lead_time(synthetic_inputs, tmp_path, capsys):
    sales, on_hand = synthetic_inputs
    code = main(["--sales", str(sales), "--on-hand", str(on_hand), "--out-dir", str(tmp_path / "out"),
                 "--lead-time-weeks", "0"])

    assert code == 2
    assert "lead_time_weeks must be between 1 and the 8-week forecast horizon" in capsys.readouterr().err


def test_module_entry_point_shows_help():
    completed = subprocess.run(
        [sys.executable, "-m", "sjpt_forecasting", "--help"],
        capture_output=True,
        text=True,
        check=False,
    )
    assert completed.returncode == 0
    assert "--on-hand" in completed.stdout

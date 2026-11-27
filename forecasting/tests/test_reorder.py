"""Advisory reorder suggestions (FR-15)."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from sjpt_forecasting.forecast import ProductForecast
from sjpt_forecasting.loader import StockRecord
from sjpt_forecasting.quality import QualityFlags
from sjpt_forecasting.reorder import reorder_suggestions
from synthetic import week

GENERATED = "2026-11-20T03:00:00Z"


def make_forecast(sku: str, units: list[float], low_confidence: bool = False) -> ProductForecast:
    reasons = ("only 6 weeks of history (fewer than 12)",) if low_confidence else ()
    return ProductForecast(
        sku=sku,
        method="naive",
        selection_basis="product_backtest",
        week_starts=tuple(week(26 + step) for step in range(len(units))),
        units=np.asarray(units, dtype=float),
        history_weeks=26,
        gap_weeks=0,
        quality=QualityFlags(low_confidence=low_confidence, reasons=reasons, zero_share=0.0),
        limitations="test limitations",
    )


def suggest(forecasts, stock, lead_time_weeks=2):
    return reorder_suggestions(forecasts, stock, lead_time_weeks, GENERATED)


def test_suggested_order_is_never_negative():
    forecasts = {"A": make_forecast("A", [10.0] * 8)}
    for on_hand in range(0, 200, 7):
        for reorder_level in (0, 5, 30, 90):
            frame = suggest(forecasts, {"A": StockRecord(on_hand, reorder_level)})
            suggested = int(frame.loc[0, "suggested_order_units"])
            assert suggested >= 0, (on_hand, reorder_level)


def test_suggestion_covers_the_shortfall_below_the_reorder_level_plus_lead_time_demand():
    forecasts = {"A": make_forecast("A", [10.0] * 8)}
    frame = suggest(forecasts, {"A": StockRecord(on_hand_units=25, reorder_level=20)}, lead_time_weeks=1)

    # Lead-time demand 10; target 20 + 10 = 30; on hand 25; shortfall 5.
    assert frame.loc[0, "forecast_lead_time_units"] == pytest.approx(10.0)
    assert frame.loc[0, "suggested_order_units"] == 5
    assert frame.loc[0, "projected_stock_units"] == pytest.approx(15.0)


def test_lead_time_changes_the_suggestion():
    forecasts = {"A": make_forecast("A", [10.0] * 8)}
    stock = {"A": StockRecord(on_hand_units=25, reorder_level=20)}

    one_week = suggest(forecasts, stock, lead_time_weeks=1)
    three_weeks = suggest(forecasts, stock, lead_time_weeks=3)

    assert one_week.loc[0, "suggested_order_units"] == 5    # 20 + 10 - 25
    assert three_weeks.loc[0, "suggested_order_units"] == 25  # 20 + 30 - 25
    assert three_weeks.loc[0, "forecast_weeks_used"].count(";") == 2


def test_forecast_weeks_used_are_the_first_lead_time_weeks():
    forecasts = {"A": make_forecast("A", [10.0] * 8)}
    frame = suggest(forecasts, {"A": StockRecord(0, 0)}, lead_time_weeks=2)

    assert frame.loc[0, "forecast_weeks_used"] == f"{week(26).isoformat()};{week(27).isoformat()}"


def test_fractional_demand_is_rounded_up_to_whole_units_and_stock_out_is_noted():
    forecasts = {"A": make_forecast("A", [7.2, 6.1] + [6.0] * 6)}
    frame = suggest(forecasts, {"A": StockRecord(on_hand_units=12, reorder_level=10)}, lead_time_weeks=2)

    # Lead-time demand 13.3; target 23.3; shortfall 11.3, rounded up to 12.
    assert frame.loc[0, "suggested_order_units"] == 12
    assert frame.loc[0, "projected_stock_units"] == pytest.approx(0.0)
    assert "Forecast demand exceeds on-hand stock within the lead time." in frame.loc[0, "reason"]


def test_reason_text_is_present_and_names_the_inputs():
    forecasts = {"A": make_forecast("A", [10.0] * 8)}
    frame = suggest(forecasts, {"A": StockRecord(on_hand_units=25, reorder_level=20)}, lead_time_weeks=1)
    reason = frame.loc[0, "reason"]

    assert reason
    assert "1-week lead time" in reason
    assert "reorder level of 20" in reason
    assert "Advisory only" in reason


def test_no_suggestion_when_stock_covers_the_lead_time_above_the_reorder_level():
    forecasts = {"A": make_forecast("A", [10.0] * 8)}
    frame = suggest(forecasts, {"A": StockRecord(on_hand_units=500, reorder_level=20)})

    assert frame.loc[0, "suggested_order_units"] == 0
    assert "No order suggested" in frame.loc[0, "reason"]


def test_sku_without_an_on_hand_record_gets_a_blank_suggestion_with_a_reason():
    forecasts = {"A": make_forecast("A", [10.0] * 8), "B": make_forecast("B", [4.0] * 8)}
    frame = suggest(forecasts, {"A": StockRecord(5, 5)})
    missing = frame.set_index("sku").loc["B"]

    assert pd.isna(missing["suggested_order_units"])
    assert pd.isna(missing["on_hand_units"])
    assert "No on-hand record" in missing["reason"]


def test_low_confidence_forecasts_are_carried_into_the_suggestion():
    forecasts = {"A": make_forecast("A", [10.0] * 8, low_confidence=True)}
    frame = suggest(forecasts, {"A": StockRecord(0, 5)})

    assert bool(frame.loc[0, "low_confidence"]) is True
    assert "low confidence" in frame.loc[0, "reason"]


@pytest.mark.parametrize("lead_time", [0, 9, -1, True, 2.0, "2"])
def test_invalid_lead_time_is_rejected(lead_time):
    forecasts = {"A": make_forecast("A", [10.0] * 8)}
    with pytest.raises(ValueError):
        reorder_suggestions(forecasts, {"A": StockRecord(0, 0)}, lead_time, GENERATED)


def test_reorder_suggestions_write_no_files(tmp_path: Path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    forecasts = {"A": make_forecast("A", [10.0] * 8)}
    frame = suggest(forecasts, {"A": StockRecord(0, 5)})

    assert len(frame) == 1
    assert list(tmp_path.iterdir()) == []


def test_no_forecasts_gives_an_empty_frame_with_the_expected_columns():
    frame = reorder_suggestions({}, {}, 2, GENERATED)

    assert frame.empty
    assert "suggested_order_units" in frame.columns

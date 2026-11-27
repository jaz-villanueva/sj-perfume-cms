"""Low-confidence flags and limitation text."""

from __future__ import annotations

import numpy as np

from sjpt_forecasting.quality import assess_quality, limitations_text
from synthetic import week


def _weeks(n: int):
    return [week(index) for index in range(n)]


def test_short_history_is_low_confidence():
    flags = assess_quality(_weeks(6), np.full(6, 10.0))

    assert flags.low_confidence
    assert any("only 6 weeks of history" in reason for reason in flags.reasons)


def test_clean_twelve_week_history_is_not_flagged():
    units = np.arange(10.0, 22.0)
    flags = assess_quality(_weeks(12), units)

    assert not flags.low_confidence
    assert flags.reasons == ()
    assert flags.zero_share == 0.0


def test_more_than_thirty_percent_zero_weeks_is_flagged():
    units = np.full(30, 5.0)
    units[np.arange(0, 30, 3)] = 0.0  # 10 of 30 weeks, which is 33%
    flags = assess_quality(_weeks(30), units)

    assert flags.low_confidence
    assert any("33% of weeks have zero units" in reason for reason in flags.reasons)


def test_exactly_thirty_percent_zero_weeks_is_not_flagged():
    units = np.full(30, 5.0)
    units[np.arange(0, 27, 3)] = 0.0  # 9 of 30 weeks, which is exactly 30%
    flags = assess_quality(_weeks(30), units)

    assert not flags.low_confidence
    assert flags.zero_share == 0.3


def test_one_off_spike_above_three_times_the_prior_median_is_flagged():
    units = np.full(12, 10.0)
    units[11] = 40.0
    flags = assess_quality(_weeks(12), units)

    assert flags.low_confidence
    spike_reason = next(reason for reason in flags.reasons if "spike" in reason)
    assert "1 one-off spike week(s)" in spike_reason
    assert f"week of {week(11).isoformat()}" in spike_reason


def test_a_week_at_exactly_three_times_the_median_is_not_a_spike():
    units = np.full(12, 10.0)
    units[11] = 30.0
    assert not assess_quality(_weeks(12), units).low_confidence


def test_spike_check_only_runs_where_a_full_prior_window_exists():
    units = np.full(12, 10.0)
    units[5] = 40.0  # fewer than eight prior weeks, so it is not tested
    assert not assess_quality(_weeks(12), units).low_confidence


def test_spike_after_a_zero_baseline_is_flagged_by_the_literal_rule():
    units = np.zeros(12)
    units[11] = 1.0  # prior median is 0, so any sale is above 3x the median
    flags = assess_quality(_weeks(12), units)

    assert flags.low_confidence
    assert any("spike" in reason for reason in flags.reasons)


def test_limitations_text_discloses_gaps_and_the_pending_model_choice():
    clean = assess_quality(_weeks(12), np.arange(10.0, 22.0))
    text = limitations_text(12, 2, clean)

    assert "2 were gap weeks filled with 0 units" in text
    assert "SRS section 5" in text
    assert "Low confidence" not in text


def test_limitations_text_lists_reasons_for_low_confidence_products():
    short = assess_quality(_weeks(6), np.full(6, 10.0))
    text = limitations_text(6, 0, short)

    assert "Low confidence: only 6 weeks of history" in text

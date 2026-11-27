"""Backtest metrics against hand-computed values, and the method selection rules."""

from __future__ import annotations

import math

import numpy as np
import pytest

from sjpt_forecasting.backtest import (
    BASIS_POOLED_NONE,
    BASIS_POOLED_SHORT,
    BASIS_PRODUCT,
    CandidateScore,
    backtest_product,
    choose_methods,
    pooled_method,
    score_candidate,
)
from sjpt_forecasting.models import CANDIDATES

TINY = np.array([4.0, 6.0, 5.0, 8.0, 7.0])


def test_naive_metrics_match_hand_calculation_on_tiny_series():
    # Holdout: weeks 2-4 (min train 2). Naive forecasts 6, 5, 8 for actuals 5, 8, 7.
    # Absolute errors 1, 3, 1: MAE 5/3, WAPE 5/20, MASE (5/3)/2 (pre-holdout diff is 2).
    score = score_candidate("A", TINY, "naive", holdout_weeks=3, min_train_weeks=2)

    assert score.eval_weeks == 3
    assert score.abs_error_sum == pytest.approx(5.0)
    assert score.actual_sum == pytest.approx(20.0)
    assert score.mae == pytest.approx(5 / 3)
    assert score.wape == pytest.approx(0.25)
    assert score.mase == pytest.approx(5 / 6)


def test_moving_average_metrics_match_hand_calculation_on_tiny_series():
    # MA4 forecasts 5, 5, 5.75 for actuals 5, 8, 7: absolute errors 0, 3, 1.25.
    score = score_candidate("A", TINY, "ma4", holdout_weeks=3, min_train_weeks=2)

    assert score.abs_error_sum == pytest.approx(4.25)
    assert score.mae == pytest.approx(17 / 12)
    assert score.wape == pytest.approx(4.25 / 20)
    assert score.mase == pytest.approx((17 / 12) / 2)


def test_default_holdout_is_the_last_eight_weeks_of_a_long_series():
    series = np.arange(1.0, 13.0)  # 1, 2, ..., 12: naive is always one unit out
    score = score_candidate("A", series, "naive")

    assert score.eval_weeks == 8
    assert score.mae == pytest.approx(1.0)
    assert score.wape == pytest.approx(8 / sum(range(5, 13)))
    assert score.mase == pytest.approx(1.0)


def test_flat_history_gives_undefined_mase():
    score = score_candidate("A", np.full(12, 5.0), "naive")

    assert score.mae == pytest.approx(0.0)
    assert score.wape == pytest.approx(0.0)
    assert math.isnan(score.mase)


def test_all_zero_holdout_gives_undefined_wape():
    score = score_candidate("A", np.zeros(12), "ma4")

    assert score.eval_weeks == 8
    assert math.isnan(score.wape)


def test_history_too_short_for_a_backtest_is_reported_without_metrics():
    score = score_candidate("A", np.array([1.0, 2.0, 3.0, 4.0]), "naive")

    assert score.eval_weeks == 0
    assert math.isnan(score.mae) and math.isnan(score.wape) and math.isnan(score.mase)


def test_backtest_product_scores_every_candidate_in_order():
    scores = backtest_product("A", np.arange(1.0, 13.0))

    assert [score.candidate for score in scores] == list(CANDIDATES)
    assert all(score.sku == "A" for score in scores)


def _score(sku: str, candidate: str, abs_sum: float, actual_sum: float, eval_weeks: int = 8) -> CandidateScore:
    wape = abs_sum / actual_sum if actual_sum > 0 else math.nan
    return CandidateScore(sku, candidate, eval_weeks, abs_sum, actual_sum, abs_sum / eval_weeks, wape, math.nan)


def test_pooled_method_uses_the_lowest_total_wape_across_products():
    scores = [
        _score("P1", "naive", 10, 50), _score("P1", "ma4", 8, 50),
        _score("P1", "ses", 9, 50), _score("P1", "holt", 20, 50),
        _score("P2", "naive", 4, 50), _score("P2", "ma4", 3, 50),
        _score("P2", "ses", 1, 50), _score("P2", "holt", 30, 50),
    ]
    # Pooled WAPE: naive 14/100, ma4 11/100, ses 10/100, holt 50/100.
    assert pooled_method(scores) == "ses"


def test_pooled_method_falls_back_to_naive_without_any_actual_demand():
    scores = [_score("P1", candidate, 0, 0) for candidate in CANDIDATES]
    assert pooled_method(scores) == "naive"


def test_constant_history_ties_go_to_the_simplest_method():
    scores = {"A": backtest_product("A", np.full(12, 5.0))}
    choice = choose_methods(scores, {"A": 12})["A"]

    assert choice.method == "naive"
    assert choice.basis == BASIS_PRODUCT


def test_product_with_enough_history_gets_its_own_lowest_wape_method():
    scores = {
        "A": [
            _score("A", "naive", 30, 100), _score("A", "ma4", 20, 100),
            _score("A", "ses", 25, 100), _score("A", "holt", 50, 100),
        ]
    }
    choice = choose_methods(scores, {"A": 12})["A"]

    assert choice.method == "ma4"
    assert choice.basis == BASIS_PRODUCT


def test_short_history_products_use_the_pooled_method():
    scores = {
        "LONG": [_score("LONG", "naive", 30, 100), _score("LONG", "ma4", 40, 100),
                 _score("LONG", "ses", 50, 100), _score("LONG", "holt", 60, 100)],
        "SHORT": [_score("SHORT", "naive", 0, 10, eval_weeks=3), _score("SHORT", "ma4", 9, 10, eval_weeks=3),
                  _score("SHORT", "ses", 9, 10, eval_weeks=3), _score("SHORT", "holt", 9, 10, eval_weeks=3)],
    }
    choices = choose_methods(scores, {"LONG": 20, "SHORT": 6})

    assert choices["SHORT"].basis == BASIS_POOLED_SHORT
    assert choices["SHORT"].method == choices["LONG"].method == "naive"
    assert choices["LONG"].basis == BASIS_PRODUCT


def test_product_with_no_usable_backtest_uses_the_pooled_method():
    scores = {
        "IDLE": [_score("IDLE", candidate, 0, 0) for candidate in CANDIDATES],
        "BUSY": [_score("BUSY", "naive", 5, 50), _score("BUSY", "ma4", 9, 50),
                 _score("BUSY", "ses", 9, 50), _score("BUSY", "holt", 9, 50)],
    }
    choice = choose_methods(scores, {"IDLE": 12, "BUSY": 12})["IDLE"]

    assert choice.basis == BASIS_POOLED_NONE
    assert choice.method == "naive"

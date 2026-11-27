"""Candidate models on series with known answers, plus a statsmodels cross-check."""

from __future__ import annotations

import numpy as np
import pytest
from statsmodels.tsa.holtwinters import Holt, SimpleExpSmoothing

from sjpt_forecasting.models import (
    CANDIDATES,
    PARAMETER_GRID,
    forecast,
    holt_linear,
    moving_average,
    naive,
    simple_exponential_smoothing,
)

NOISY = np.array([3.0, 9.0, 2.0, 8.0, 4.0, 7.0, 5.0, 6.0, 5.5, 6.5, 5.0, 7.0])


def test_constant_series_is_forecast_as_that_constant_by_every_model():
    history = [5.0] * 10
    for method in CANDIDATES:
        np.testing.assert_allclose(forecast(method, history, 4), [5.0, 5.0, 5.0, 5.0], err_msg=method)


def test_naive_repeats_the_last_week():
    np.testing.assert_allclose(naive([1.0, 2.0, 5.0], 2), [5.0, 5.0])
    np.testing.assert_allclose(forecast("naive", [1, 2, 5], 3), [5.0, 5.0, 5.0])


def test_moving_average_uses_the_last_four_weeks():
    np.testing.assert_allclose(moving_average([2, 4, 6, 8, 10], 3), [7.0, 7.0, 7.0])
    np.testing.assert_allclose(forecast("ma4", [2, 4, 6, 8, 10], 2), [7.0, 7.0])


def test_moving_average_uses_all_weeks_when_history_is_shorter_than_four():
    np.testing.assert_allclose(moving_average([1.0, 2.0], 1), [1.5])


def test_simple_smoothing_with_fixed_alpha_matches_hand_calculation():
    # level starts at 10; 0.5*12 + 0.5*10 = 11; 0.5*14 + 0.5*11 = 12.5
    np.testing.assert_allclose(simple_exponential_smoothing([10, 12, 14], 2, alpha=0.5), [12.5, 12.5])


def test_simple_smoothing_with_alpha_one_repeats_the_last_week():
    np.testing.assert_allclose(simple_exponential_smoothing([10, 12, 14], 2, alpha=1.0), [14.0, 14.0])


def test_holt_follows_a_linear_series_exactly():
    np.testing.assert_allclose(holt_linear([10, 12, 14, 16], 3), [18.0, 20.0, 22.0])
    np.testing.assert_allclose(forecast("holt", [10, 12], 3), [14.0, 16.0, 18.0])


def test_holt_with_fixed_parameters_still_follows_a_linear_series():
    np.testing.assert_allclose(holt_linear([10, 12, 14, 16], 2, alpha=0.2, beta=0.9), [18.0, 20.0])


def test_single_observation_is_forecast_flat_by_every_model():
    for method in CANDIDATES:
        np.testing.assert_allclose(forecast(method, [7.0], 3), [7.0, 7.0, 7.0], err_msg=method)


def test_negative_trend_is_clipped_at_zero():
    np.testing.assert_allclose(forecast("holt", [10, 8, 6, 4, 2, 0], 3), [0.0, 0.0, 0.0])


@pytest.mark.parametrize("alpha", [0.0, 1.5, -0.2])
def test_out_of_range_smoothing_parameter_is_rejected(alpha):
    with pytest.raises(ValueError):
        simple_exponential_smoothing([1, 2, 3], 1, alpha=alpha)
    with pytest.raises(ValueError):
        holt_linear([1, 2, 3], 1, alpha=alpha)


@pytest.mark.parametrize("horizon", [0, -1, 2.5, True, "8"])
def test_invalid_horizon_is_rejected(horizon):
    with pytest.raises(ValueError):
        naive([1, 2, 3], horizon)


def test_empty_or_non_finite_history_is_rejected():
    with pytest.raises(ValueError):
        naive([], 1)
    with pytest.raises(ValueError):
        naive([1.0, float("nan")], 1)


def test_unknown_method_is_rejected():
    with pytest.raises(ValueError, match="unknown method"):
        forecast("arima", [1, 2, 3], 1)


@pytest.mark.parametrize("alpha", [0.05, 0.3, 0.8, 0.95])
def test_simple_smoothing_matches_statsmodels_at_fixed_alpha(alpha):
    # statsmodels starts its state before the first observation, so the equivalent
    # call fits the history after week one from the first week's level.
    expected = (
        SimpleExpSmoothing(NOISY[1:], initialization_method="known", initial_level=NOISY[0])
        .fit(smoothing_level=alpha, optimized=False)
        .forecast(8)
    )
    np.testing.assert_allclose(simple_exponential_smoothing(NOISY, 8, alpha=alpha), expected, rtol=1e-9, atol=1e-9)


@pytest.mark.parametrize("alpha", [0.05, 0.3, 0.8, 0.95])
@pytest.mark.parametrize("beta", [0.05, 0.1, 0.5, 0.95])
def test_holt_matches_statsmodels_at_fixed_parameters(alpha, beta):
    slope = (NOISY[-1] - NOISY[0]) / (NOISY.size - 1)
    expected = (
        Holt(NOISY[1:], initialization_method="known", initial_level=NOISY[0], initial_trend=slope)
        .fit(smoothing_level=alpha, smoothing_trend=beta, optimized=False)
        .forecast(8)
    )
    np.testing.assert_allclose(holt_linear(NOISY, 8, alpha=alpha, beta=beta), expected, rtol=1e-9, atol=1e-9)


def _ses_sse(values: np.ndarray, alpha: float) -> float:
    level = values[0]
    total = 0.0
    for observed in values[1:]:
        error = observed - level
        total += error * error
        level = level + alpha * error
    return total


def _holt_sse(values: np.ndarray, alpha: float, beta: float) -> float:
    slope = (values[-1] - values[0]) / (values.size - 1)
    level, trend = values[0], slope
    total = 0.0
    for observed in values[1:]:
        prediction = level + trend
        error = observed - prediction
        total += error * error
        new_level = prediction + alpha * error
        trend = trend + beta * (new_level - level - trend)
        level = new_level
    return total


def test_simple_smoothing_grid_search_picks_the_lowest_in_sample_error():
    best_alpha = min(PARAMETER_GRID, key=lambda alpha: (_ses_sse(NOISY, alpha), alpha))
    np.testing.assert_allclose(
        simple_exponential_smoothing(NOISY, 3),
        simple_exponential_smoothing(NOISY, 3, alpha=best_alpha),
    )


def test_holt_grid_search_picks_the_lowest_in_sample_error():
    pairs = [(a, b) for a in PARAMETER_GRID for b in PARAMETER_GRID]
    best_alpha, best_beta = min(pairs, key=lambda pair: (_holt_sse(NOISY, *pair), pair))
    np.testing.assert_allclose(
        holt_linear(NOISY, 3),
        holt_linear(NOISY, 3, alpha=best_alpha, beta=best_beta),
    )


def test_models_are_deterministic():
    for method in CANDIDATES:
        first = forecast(method, NOISY, 8)
        second = forecast(method, NOISY, 8)
        np.testing.assert_array_equal(first, second, err_msg=method)

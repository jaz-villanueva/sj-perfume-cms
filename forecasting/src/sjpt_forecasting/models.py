"""Candidate forecasting models for weekly units.

Each model takes a weekly history (oldest value first) and a horizon, and
returns the forecast for the next ``horizon`` weeks. Forecasts are clipped at
zero because units cannot be negative.

The models are deterministic. Simple exponential smoothing and Holt's linear
trend start from the first observed level (and the average slope, for Holt).
Their smoothing parameters are chosen from a fixed grid by minimising the
in-sample one-step squared error; ties go to the smaller value.

With fixed parameters, the forecasts equal ``statsmodels.tsa.holtwinters`` fitted
with ``initialization_method="known"`` on the history after its first week, with
the first week's value as the initial level and the average slope as the initial
trend. The tests check this equivalence.
"""

from __future__ import annotations

from typing import Callable

import numpy as np

CANDIDATES: tuple[str, ...] = ("naive", "ma4", "ses", "holt")
"""Candidate method names, in tie-break order (simplest first)."""

MA_WINDOW = 4

PARAMETER_GRID: tuple[float, ...] = tuple(round(float(value), 2) for value in np.arange(0.05, 1.0, 0.05))
"""Smoothing parameter values searched by SES and Holt: 0.05 to 0.95 in steps of 0.05."""


def _as_history(history: object) -> np.ndarray:
    values = np.asarray(history, dtype=float)
    if values.ndim != 1 or values.size == 0:
        raise ValueError("history must be a non-empty one-dimensional sequence")
    if not np.all(np.isfinite(values)):
        raise ValueError("history must contain only finite numbers")
    return values


def _check_horizon(horizon: object) -> int:
    if isinstance(horizon, bool) or not isinstance(horizon, (int, np.integer)) or horizon < 1:
        raise ValueError(f"horizon must be a positive integer (got {horizon!r})")
    return int(horizon)


def _check_parameter(value: float, name: str) -> float:
    if not 0.0 < float(value) <= 1.0:
        raise ValueError(f"{name} must be in (0, 1] (got {value})")
    return float(value)


def naive(history: object, horizon: int) -> np.ndarray:
    """Repeat the last observed week."""
    values = _as_history(history)
    return np.full(_check_horizon(horizon), values[-1])


def moving_average(history: object, horizon: int, window: int = MA_WINDOW) -> np.ndarray:
    """Repeat the mean of the last ``window`` weeks (all weeks if history is shorter)."""
    values = _as_history(history)
    return np.full(_check_horizon(horizon), values[-window:].mean())


def _ses_states(values: np.ndarray, alphas: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Run simple smoothing for every alpha at once. Returns (final level, SSE)."""
    level = np.full(alphas.shape, values[0], dtype=float)
    sse = np.zeros(alphas.shape, dtype=float)
    for observed in values[1:]:
        error = observed - level
        sse += error * error
        level = level + alphas * error
    return level, sse


def simple_exponential_smoothing(
    history: object, horizon: int, alpha: float | None = None
) -> np.ndarray:
    """Flat forecast at the smoothed level. ``alpha`` fixes the parameter; None searches the grid."""
    values = _as_history(history)
    steps = _check_horizon(horizon)
    if values.size == 1:
        return np.full(steps, values[0])
    grid = PARAMETER_GRID if alpha is None else (_check_parameter(alpha, "alpha"),)
    level, sse = _ses_states(values, np.asarray(grid, dtype=float))
    return np.full(steps, level[int(np.argmin(sse))])


def _holt_states(
    values: np.ndarray, alphas: np.ndarray, betas: np.ndarray
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Run Holt's linear method for every (alpha, beta) pair. Returns (level, trend, SSE)."""
    slope = (values[-1] - values[0]) / (values.size - 1)
    level = np.full(alphas.shape, values[0], dtype=float)
    trend = np.full(alphas.shape, slope, dtype=float)
    sse = np.zeros(alphas.shape, dtype=float)
    for observed in values[1:]:
        prediction = level + trend
        error = observed - prediction
        sse += error * error
        new_level = prediction + alphas * error
        trend = trend + betas * (new_level - level - trend)
        level = new_level
    return level, trend, sse


def holt_linear(
    history: object,
    horizon: int,
    alpha: float | None = None,
    beta: float | None = None,
) -> np.ndarray:
    """Holt's linear trend. Parameters given as None are searched on the grid."""
    values = _as_history(history)
    steps = _check_horizon(horizon)
    if values.size == 1:
        return np.full(steps, values[0])
    alphas = PARAMETER_GRID if alpha is None else (_check_parameter(alpha, "alpha"),)
    betas = PARAMETER_GRID if beta is None else (_check_parameter(beta, "beta"),)
    alpha_grid, beta_grid = np.meshgrid(
        np.asarray(alphas, dtype=float), np.asarray(betas, dtype=float), indexing="ij"
    )
    level, trend, sse = _holt_states(values, alpha_grid.ravel(), beta_grid.ravel())
    best = int(np.argmin(sse))
    return level[best] + np.arange(1, steps + 1) * trend[best]


_MODELS: dict[str, Callable[..., np.ndarray]] = {
    "naive": naive,
    "ma4": moving_average,
    "ses": simple_exponential_smoothing,
    "holt": holt_linear,
}


def forecast(method: str, history: object, horizon: int) -> np.ndarray:
    """Forecast ``horizon`` weeks with the named candidate, clipped at zero."""
    if method not in _MODELS:
        raise ValueError(f"unknown method '{method}'; expected one of {', '.join(CANDIDATES)}")
    return np.maximum(_MODELS[method](history, horizon), 0.0)

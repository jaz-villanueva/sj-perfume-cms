"""Rolling-origin backtest and default method selection (NFR-12).

For each product, the last ``holdout_weeks`` weeks are held out. Each held-out
week is forecast one week ahead from all the history before it (an expanding
window that starts at ``min_train_weeks``). Errors are then summarised as:

- MAE: mean absolute error, in units per week.
- WAPE: sum of absolute errors divided by the sum of actual units.
- MASE: MAE divided by the mean absolute week-on-week change in the history
  before the holdout (the scale used by the naive "same as last week" method).
  Below 1 means the candidate beats naive on that history.

Selection: a product with at least ``MIN_HISTORY_WEEKS`` of history gets the
candidate with the lowest WAPE on its own backtest. Other products, and
products with no usable backtest, use one pooled method. The pooled method is
the candidate with the lowest WAPE over all products' backtest points. This
choice is a default, not a final decision (SRS section 5).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable, Mapping

import numpy as np

from sjpt_forecasting.config import HOLDOUT_WEEKS, MIN_HISTORY_WEEKS, MIN_TRAIN_WEEKS
from sjpt_forecasting.models import CANDIDATES, forecast

BASIS_PRODUCT = "product_backtest"
BASIS_POOLED_SHORT = "pooled_short_history"
BASIS_POOLED_NONE = "pooled_no_backtest"


@dataclass(frozen=True)
class CandidateScore:
    """Backtest result for one candidate on one product."""

    sku: str
    candidate: str
    eval_weeks: int
    abs_error_sum: float
    actual_sum: float
    mae: float
    wape: float
    mase: float


@dataclass(frozen=True)
class MethodChoice:
    """The method used for a product's forecast, and why."""

    sku: str
    method: str
    basis: str


def score_candidate(
    sku: str,
    units: np.ndarray,
    candidate: str,
    holdout_weeks: int = HOLDOUT_WEEKS,
    min_train_weeks: int = MIN_TRAIN_WEEKS,
) -> CandidateScore:
    """Score one candidate with one-week-ahead rolling-origin forecasts.

    Metrics are NaN when they cannot be computed (no holdout weeks, zero total
    actual units for WAPE, or a flat pre-holdout history for MASE).
    """
    values = np.asarray(units, dtype=float)
    n_weeks = values.size
    holdout = min(holdout_weeks, n_weeks - min_train_weeks)
    if holdout < 1:
        return CandidateScore(sku, candidate, 0, 0.0, 0.0, np.nan, np.nan, np.nan)

    start = n_weeks - holdout
    abs_errors = np.empty(holdout, dtype=float)
    actuals = np.empty(holdout, dtype=float)
    for position, index in enumerate(range(start, n_weeks)):
        predicted = forecast(candidate, values[:index], 1)[0]
        abs_errors[position] = abs(values[index] - predicted)
        actuals[position] = values[index]

    abs_error_sum = float(abs_errors.sum())
    actual_sum = float(actuals.sum())
    mae = abs_error_sum / holdout
    wape = abs_error_sum / actual_sum if actual_sum > 0 else np.nan

    pre_holdout = values[:start]
    if pre_holdout.size >= 2:
        scale = float(np.mean(np.abs(np.diff(pre_holdout))))
        mase = mae / scale if scale > 0 else np.nan
    else:
        mase = np.nan

    return CandidateScore(
        sku=sku,
        candidate=candidate,
        eval_weeks=holdout,
        abs_error_sum=abs_error_sum,
        actual_sum=actual_sum,
        mae=mae,
        wape=wape,
        mase=mase,
    )


def backtest_product(
    sku: str,
    units: np.ndarray,
    holdout_weeks: int = HOLDOUT_WEEKS,
    min_train_weeks: int = MIN_TRAIN_WEEKS,
) -> list[CandidateScore]:
    """Score every candidate on one product, in ``CANDIDATES`` order."""
    return [
        score_candidate(sku, units, candidate, holdout_weeks, min_train_weeks)
        for candidate in CANDIDATES
    ]


def pooled_method(scores: Iterable[CandidateScore]) -> str:
    """Return the candidate with the lowest WAPE over all scored points.

    Falls back to ``naive`` when there is no usable actual demand at all.
    """
    totals: dict[str, tuple[float, float]] = {candidate: (0.0, 0.0) for candidate in CANDIDATES}
    for score in scores:
        error_total, actual_total = totals[score.candidate]
        totals[score.candidate] = (error_total + score.abs_error_sum, actual_total + score.actual_sum)

    best_method = "naive"
    best_wape = np.inf
    for candidate in CANDIDATES:
        error_total, actual_total = totals[candidate]
        if actual_total <= 0:
            continue
        wape = error_total / actual_total
        if wape < best_wape:
            best_method, best_wape = candidate, wape
    return best_method


def choose_methods(
    scores_by_sku: Mapping[str, list[CandidateScore]],
    history_weeks: Mapping[str, int],
) -> dict[str, MethodChoice]:
    """Choose one method per product, as described in the module docstring."""
    pooled = pooled_method(score for scores in scores_by_sku.values() for score in scores)
    choices: dict[str, MethodChoice] = {}
    for sku in sorted(scores_by_sku):
        if history_weeks[sku] < MIN_HISTORY_WEEKS:
            choices[sku] = MethodChoice(sku, pooled, BASIS_POOLED_SHORT)
            continue
        best: CandidateScore | None = None
        for score in scores_by_sku[sku]:
            if np.isfinite(score.wape) and (best is None or score.wape < best.wape):
                best = score
        if best is None:
            choices[sku] = MethodChoice(sku, pooled, BASIS_POOLED_NONE)
        else:
            choices[sku] = MethodChoice(sku, best.candidate, BASIS_PRODUCT)
    return choices

"""Low-confidence flags and limitation text for each product (NFR-11).

A product is low confidence when any of these holds:

- it has fewer than ``MIN_HISTORY_WEEKS`` weeks of history;
- more than ``MAX_ZERO_SHARE`` of its weeks have zero units (gap weeks count as zero);
- it has a one-off spike: a week above ``SPIKE_MULTIPLIER`` times the median of
  the prior ``SPIKE_WINDOW_WEEKS`` weeks. The check only runs where a full prior
  window exists, and it covers the whole history.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

import numpy as np

from sjpt_forecasting.config import (
    MAX_ZERO_SHARE,
    MIN_HISTORY_WEEKS,
    SPIKE_MULTIPLIER,
    SPIKE_WINDOW_WEEKS,
)


@dataclass(frozen=True)
class QualityFlags:
    """Confidence assessment for one product's history."""

    low_confidence: bool
    reasons: tuple[str, ...]
    zero_share: float


def _format_units(value: float) -> str:
    return f"{value:g}"


def assess_quality(week_starts: list[date], units: np.ndarray) -> QualityFlags:
    """Apply the low-confidence rules to one product's weekly series."""
    values = np.asarray(units, dtype=float)
    n_weeks = values.size
    reasons: list[str] = []

    if n_weeks < MIN_HISTORY_WEEKS:
        reasons.append(f"only {n_weeks} weeks of history (fewer than {MIN_HISTORY_WEEKS})")

    zero_weeks = int(np.count_nonzero(values == 0))
    zero_share = zero_weeks / n_weeks
    # Integer comparison avoids float rounding at the 30% boundary.
    if zero_weeks * 100 > round(MAX_ZERO_SHARE * 100) * n_weeks:
        reasons.append(
            f"{zero_share:.0%} of weeks have zero units (more than {MAX_ZERO_SHARE:.0%})"
        )

    spike_indexes: list[int] = []
    for index in range(SPIKE_WINDOW_WEEKS, n_weeks):
        baseline = float(np.median(values[index - SPIKE_WINDOW_WEEKS : index]))
        if values[index] > SPIKE_MULTIPLIER * baseline:
            spike_indexes.append(index)
    if spike_indexes:
        first = spike_indexes[0]
        reasons.append(
            f"{len(spike_indexes)} one-off spike week(s) above {SPIKE_MULTIPLIER:g}x the prior "
            f"{SPIKE_WINDOW_WEEKS}-week median (first: week of {week_starts[first].isoformat()}, "
            f"{_format_units(values[first])} units)"
        )

    return QualityFlags(
        low_confidence=bool(reasons),
        reasons=tuple(reasons),
        zero_share=zero_share,
    )


def limitations_text(n_weeks: int, gap_weeks: int, quality: QualityFlags) -> str:
    """Plain-language limitations shown with every forecast row of a product."""
    parts = [
        f"Estimate from {n_weeks} weekly points, of which {gap_weeks} were gap weeks "
        "filled with 0 units.",
        "Zero weeks may be stock-outs rather than low demand.",
        "Assumes past demand patterns continue; promotions, price changes and new listings "
        "are not modelled.",
        "The method is a default pending the client data review (SRS section 5).",
    ]
    if quality.low_confidence:
        parts.append("Low confidence: " + "; ".join(quality.reasons) + ".")
    return " ".join(parts)

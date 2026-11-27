"""Build the weekly forecast for every product with its chosen method."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Mapping

import numpy as np
import pandas as pd

from sjpt_forecasting.backtest import MethodChoice
from sjpt_forecasting.loader import WEEK, SalesHistory
from sjpt_forecasting.models import forecast
from sjpt_forecasting.quality import QualityFlags, assess_quality, limitations_text

LABEL = "estimate"

FORECAST_COLUMNS = (
    "sku",
    "week_start",
    "forecast_units",
    "method",
    "generated_at",
    "horizon_weeks",
    "label",
    "low_confidence",
    "limitations",
)


@dataclass(frozen=True)
class ProductForecast:
    """Forecast and assessment for one product. Units are full precision."""

    sku: str
    method: str
    selection_basis: str
    week_starts: tuple[date, ...]
    units: np.ndarray
    history_weeks: int
    gap_weeks: int
    quality: QualityFlags
    limitations: str


def future_weeks(as_of_week: date, horizon: int) -> tuple[date, ...]:
    """The ``horizon`` Mondays after the as-of week."""
    return tuple(as_of_week + WEEK * step for step in range(1, horizon + 1))


def build_forecasts(
    history: SalesHistory,
    choices: Mapping[str, MethodChoice],
    horizon: int,
) -> dict[str, ProductForecast]:
    """Forecast every product in ``history`` with the method in ``choices``."""
    weeks = future_weeks(history.as_of_week, horizon)
    forecasts: dict[str, ProductForecast] = {}
    for sku, product in sorted(history.products.items()):
        choice = choices[sku]
        units = forecast(choice.method, product.units, horizon)
        quality = assess_quality(product.week_starts(), product.units)
        forecasts[sku] = ProductForecast(
            sku=sku,
            method=choice.method,
            selection_basis=choice.basis,
            week_starts=weeks,
            units=units,
            history_weeks=product.n_weeks,
            gap_weeks=product.gap_weeks,
            quality=quality,
            limitations=limitations_text(product.n_weeks, product.gap_weeks, quality),
        )
    return forecasts


def forecast_frame(
    forecasts: Mapping[str, ProductForecast], generated_at: str, horizon: int
) -> pd.DataFrame:
    """One row per product and forecast week, with the NFR-11 transparency columns."""
    rows = []
    for product in forecasts.values():
        for week, units in zip(product.week_starts, product.units):
            rows.append(
                {
                    "sku": product.sku,
                    "week_start": week.isoformat(),
                    "forecast_units": round(float(units), 1),
                    "method": product.method,
                    "generated_at": generated_at,
                    "horizon_weeks": horizon,
                    "label": LABEL,
                    "low_confidence": product.quality.low_confidence,
                    "limitations": product.limitations,
                }
            )
    return pd.DataFrame(rows, columns=list(FORECAST_COLUMNS))

"""Advisory reorder suggestions (FR-15).

Projected stock is on-hand units minus the forecast demand over the supplier
lead time (never below zero). If projected stock falls below the reorder level,
the shortfall is suggested as an order:

    suggested_order_units = max(0, ceil(reorder_level + lead_time_demand - on_hand))

This formula is provisional. The README notes that SRS v1.0 had a different
formula and that it must be confirmed with the client.

Suggestions are advisory only. This module computes numbers and text. It never
places, sends or records an order, and it writes no files.
"""

from __future__ import annotations

import math
from typing import Mapping

import pandas as pd

from sjpt_forecasting.forecast import ProductForecast
from sjpt_forecasting.loader import StockRecord

REORDER_LABEL = "advisory"

REORDER_COLUMNS = (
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
)

_ADVISORY_NOTE = "Advisory only: nothing is ordered or sent."


def _check_lead_time(lead_time_weeks: object, horizon: int) -> int:
    if isinstance(lead_time_weeks, bool) or not isinstance(lead_time_weeks, int):
        raise ValueError(f"lead_time_weeks must be a whole number of weeks (got {lead_time_weeks!r})")
    if not 1 <= lead_time_weeks <= horizon:
        raise ValueError(
            f"lead_time_weeks must be between 1 and the {horizon}-week forecast horizon "
            f"(got {lead_time_weeks}); extend the horizon before using a longer lead time"
        )
    return lead_time_weeks


def _blank_row(
    sku: str, method: str, lead_time_weeks: int, weeks_used: str, low_confidence: bool, generated_at: str
) -> dict[str, object]:
    return {
        "sku": sku,
        "method": method,
        "lead_time_weeks": lead_time_weeks,
        "on_hand_units": None,
        "reorder_level": None,
        "forecast_lead_time_units": None,
        "projected_stock_units": None,
        "suggested_order_units": None,
        "forecast_weeks_used": weeks_used,
        "low_confidence": low_confidence,
        "reason": (
            "No on-hand record was supplied for this SKU, so no suggestion is computed. "
            + _ADVISORY_NOTE
        ),
        "generated_at": generated_at,
        "label": REORDER_LABEL,
    }


def reorder_suggestions(
    forecasts: Mapping[str, ProductForecast],
    stock: Mapping[str, StockRecord],
    lead_time_weeks: int,
    generated_at: str,
) -> pd.DataFrame:
    """Return one advisory row per forecast product. Pure: writes nothing."""
    if not forecasts:
        return _as_frame([])
    horizon = min(len(product.units) for product in forecasts.values())
    lead_time = _check_lead_time(lead_time_weeks, horizon)

    rows: list[dict[str, object]] = []
    for sku in sorted(forecasts):
        product = forecasts[sku]
        weeks_used = ";".join(week.isoformat() for week in product.week_starts[:lead_time])
        record = stock.get(sku)
        if record is None:
            rows.append(
                _blank_row(sku, product.method, lead_time, weeks_used, product.quality.low_confidence, generated_at)
            )
            continue

        lead_time_demand = float(product.units[:lead_time].sum())
        projected = max(0.0, record.on_hand_units - lead_time_demand)
        shortfall = record.reorder_level + lead_time_demand - record.on_hand_units
        suggested = max(0, math.ceil(round(shortfall, 6)))

        span = f"weeks {product.week_starts[0].isoformat()} to {product.week_starts[lead_time - 1].isoformat()}"
        if suggested > 0:
            reason = (
                f"Projected stock after the {lead_time}-week lead time is {projected:.1f} units "
                f"(on hand {record.on_hand_units} minus forecast demand {lead_time_demand:.1f} over {span}). "
                f"That is below the reorder level of {record.reorder_level}, so an advisory order of "
                f"{suggested} units is suggested."
            )
        else:
            reason = (
                f"Projected stock after the {lead_time}-week lead time is {projected:.1f} units "
                f"(on hand {record.on_hand_units} minus forecast demand {lead_time_demand:.1f} over {span}), "
                f"at or above the reorder level of {record.reorder_level}. No order suggested."
            )
        if record.on_hand_units < lead_time_demand:
            reason += " Forecast demand exceeds on-hand stock within the lead time."
        if product.quality.low_confidence:
            reason += " The forecast is low confidence, so check before acting."
        reason += " " + _ADVISORY_NOTE

        rows.append(
            {
                "sku": sku,
                "method": product.method,
                "lead_time_weeks": lead_time,
                "on_hand_units": record.on_hand_units,
                "reorder_level": record.reorder_level,
                "forecast_lead_time_units": round(lead_time_demand, 1),
                "projected_stock_units": round(projected, 1),
                "suggested_order_units": suggested,
                "forecast_weeks_used": weeks_used,
                "low_confidence": product.quality.low_confidence,
                "reason": reason,
                "generated_at": generated_at,
                "label": REORDER_LABEL,
            }
        )
    return _as_frame(rows)


_WHOLE_UNIT_COLUMNS = ("on_hand_units", "reorder_level", "suggested_order_units")


def _as_frame(rows: list[dict[str, object]]) -> pd.DataFrame:
    """Build the output frame. Whole-unit columns use nullable integers so blanks stay blank."""
    frame = pd.DataFrame(rows, columns=list(REORDER_COLUMNS))
    return frame.astype({column: "Int64" for column in _WHOLE_UNIT_COLUMNS})

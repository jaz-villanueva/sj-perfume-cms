"""Synthetic data for the tests. Nothing here comes from client records."""

from __future__ import annotations

from datetime import date, timedelta

FIRST_MONDAY = date(2026, 1, 5)
"""A Monday, used as week 0 of every synthetic series."""

SALES_HEADER = ["sku", "week_start", "units"]
ON_HAND_HEADER = ["sku", "on_hand_units", "reorder_level"]


def week(index: int) -> date:
    """The Monday that is ``index`` weeks after FIRST_MONDAY."""
    return FIRST_MONDAY + timedelta(weeks=index)


def synthetic_sales_rows() -> list[list[str]]:
    """Deterministic 26-week sales for five products, with one gap and one spike.

    PERF-A: steady growth from 20 to 45 units.
    PERF-B: repeating pattern with one missing week (a gap).
    PERF-C: a new product, launched in week 20, so it has six weeks of history.
    PERF-D: sells in every third week only (about two-thirds zeros).
    PERF-E: flat at 8 units with a single spike to 60 in week 15.
    """
    rows: list[list[str]] = []
    for index in range(26):
        rows.append(["PERF-A", week(index).isoformat(), str(20 + index)])
        if index != 10:
            rows.append(["PERF-B", week(index).isoformat(), str(10 + (index * 7) % 21)])
        if index % 3 == 0:
            rows.append(["PERF-D", week(index).isoformat(), "3"])
        rows.append(["PERF-E", week(index).isoformat(), "60" if index == 15 else "8"])
    for offset, units in enumerate([5, 6, 4, 7, 6, 8]):
        rows.append(["PERF-C", week(20 + offset).isoformat(), str(units)])
    return rows


def synthetic_on_hand_rows() -> list[list[str]]:
    """On-hand records. PERF-C has none, and PERF-ZZZ has no sales."""
    return [
        ["PERF-A", "40", "30"],
        ["PERF-B", "100", "50"],
        ["PERF-D", "0", "5"],
        ["PERF-E", "20", "15"],
        ["PERF-ZZZ", "7", "3"],
    ]

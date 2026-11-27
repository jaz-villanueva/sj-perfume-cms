"""Read and validate the weekly sales CSV and the on-hand CSV.

Every problem in a file is collected and reported together, each with its
line number (line 1 is the header). Weeks between a product's first recorded
week and the latest week in the file are filled with 0 units and counted as
gaps, so each product's series ends on the same calendar week.
"""

from __future__ import annotations

import csv
import re
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path
from typing import Sequence

import numpy as np

WEEK = timedelta(weeks=1)

_ISO_DATE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
_WHOLE_NUMBER = re.compile(r"-?[0-9]+")
_DECIMAL = re.compile(r"-?[0-9]+(\.[0-9]+)?")


class InputDataError(ValueError):
    """An input CSV failed validation. ``errors`` lists every problem found."""

    def __init__(self, source: str, errors: Sequence[str]):
        self.source = str(source)
        self.errors = list(errors)
        detail = "\n".join(f"  - {message}" for message in self.errors)
        super().__init__(
            f"{self.source} failed validation ({len(self.errors)} problem(s)):\n{detail}"
        )


@dataclass(frozen=True)
class ProductHistory:
    """Weekly units for one product, from its first recorded week to the as-of week."""

    sku: str
    first_week: date
    last_sale_week: date
    units: np.ndarray
    is_gap: np.ndarray

    @property
    def n_weeks(self) -> int:
        return int(self.units.size)

    @property
    def gap_weeks(self) -> int:
        return int(self.is_gap.sum())

    def week_starts(self) -> list[date]:
        return [self.first_week + WEEK * index for index in range(self.n_weeks)]


@dataclass(frozen=True)
class SalesHistory:
    """Validated and gap-filled sales for every product in the file."""

    as_of_week: date
    products: dict[str, ProductHistory]


@dataclass(frozen=True)
class StockRecord:
    """Current on-hand units and reorder level for one product."""

    on_hand_units: int
    reorder_level: int


def _read_rows(
    path: Path, required: tuple[str, ...]
) -> tuple[list[str], list[tuple[int, dict[str, str]]]]:
    """Return the header names and (line number, cell mapping) for each non-blank row."""
    try:
        with path.open(newline="", encoding="utf-8-sig") as handle:
            reader = csv.reader(handle)
            header = next(reader, None)
            if header is None:
                raise InputDataError(path.name, ["file is empty"])
            names = [name.strip().lower() for name in header]
            missing = [column for column in required if column not in names]
            if missing:
                raise InputDataError(
                    path.name,
                    [
                        f"missing required column(s): {', '.join(missing)}"
                        f" (found: {', '.join(names)})"
                    ],
                )
            rows: list[tuple[int, dict[str, str]]] = []
            for cells in reader:
                if not any(cell.strip() for cell in cells):
                    continue
                record = {
                    name: (cells[index].strip() if index < len(cells) else "")
                    for index, name in enumerate(names)
                }
                rows.append((reader.line_num, record))
    except UnicodeDecodeError as exc:
        raise InputDataError(path.name, ["file is not UTF-8 encoded"]) from exc
    if not rows:
        raise InputDataError(path.name, ["no data rows found"])
    return names, rows


def _parse_week(raw: str, line: int, errors: list[str]) -> date | None:
    if not _ISO_DATE.fullmatch(raw):
        errors.append(f"line {line}: week_start '{raw}' is not an ISO date (YYYY-MM-DD)")
        return None
    try:
        value = date.fromisoformat(raw)
    except ValueError:
        errors.append(f"line {line}: week_start '{raw}' is not a valid calendar date")
        return None
    if value.weekday() != 0:
        errors.append(f"line {line}: week_start {raw} is a {value:%A}, not a Monday")
        return None
    return value


def _parse_units(raw: str, line: int, errors: list[str], field: str = "units") -> int | None:
    if raw == "":
        errors.append(f"line {line}: {field} is blank")
        return None
    if not _WHOLE_NUMBER.fullmatch(raw):
        errors.append(f"line {line}: {field} '{raw}' is not a whole number")
        return None
    value = int(raw)
    if value < 0:
        errors.append(f"line {line}: {field} must be non-negative (got {value})")
        return None
    return value


def _check_revenue(raw: str, line: int, errors: list[str]) -> None:
    if not _DECIMAL.fullmatch(raw):
        errors.append(f"line {line}: revenue '{raw}' is not a number")
    elif raw.startswith("-"):
        errors.append(f"line {line}: revenue must be non-negative (got {raw})")


def load_sales_csv(path: str | Path) -> SalesHistory:
    """Read a weekly sales CSV with columns sku, week_start, units and optional revenue.

    Raises InputDataError listing every problem with its line number.
    """
    path = Path(path)
    names, rows = _read_rows(path, ("sku", "week_start", "units"))
    has_revenue = "revenue" in names
    errors: list[str] = []
    valid: list[tuple[str, date, int]] = []
    first_line: dict[tuple[str, date], int] = {}

    for line, record in rows:
        error_count = len(errors)
        sku = record["sku"]
        if not sku:
            errors.append(f"line {line}: sku is blank")
        week = _parse_week(record["week_start"], line, errors)
        units = _parse_units(record["units"], line, errors)
        if has_revenue and record.get("revenue", ""):
            _check_revenue(record["revenue"], line, errors)
        if len(errors) > error_count or week is None or units is None:
            continue
        key = (sku, week)
        if key in first_line:
            errors.append(
                f"line {line}: duplicate sku '{sku}' for week {week.isoformat()}"
                f" (first seen on line {first_line[key]})"
            )
            continue
        first_line[key] = line
        valid.append((sku, week, units))

    if errors:
        raise InputDataError(path.name, errors)

    as_of = max(week for _, week, _ in valid)
    recorded: dict[str, dict[date, int]] = {}
    for sku, week, units in valid:
        recorded.setdefault(sku, {})[week] = units

    products: dict[str, ProductHistory] = {}
    for sku in sorted(recorded):
        weeks = recorded[sku]
        first = min(weeks)
        n_weeks = (as_of - first).days // 7 + 1
        units_array = np.zeros(n_weeks, dtype=float)
        is_gap = np.ones(n_weeks, dtype=bool)
        for week, units in weeks.items():
            index = (week - first).days // 7
            units_array[index] = units
            is_gap[index] = False
        products[sku] = ProductHistory(
            sku=sku,
            first_week=first,
            last_sale_week=max(weeks),
            units=units_array,
            is_gap=is_gap,
        )
    return SalesHistory(as_of_week=as_of, products=products)


def load_on_hand_csv(path: str | Path) -> dict[str, StockRecord]:
    """Read an on-hand CSV with columns sku, on_hand_units, reorder_level."""
    path = Path(path)
    _, rows = _read_rows(path, ("sku", "on_hand_units", "reorder_level"))
    errors: list[str] = []
    records: dict[str, StockRecord] = {}
    first_line: dict[str, int] = {}

    for line, record in rows:
        error_count = len(errors)
        sku = record["sku"]
        if not sku:
            errors.append(f"line {line}: sku is blank")
        on_hand = _parse_units(record["on_hand_units"], line, errors, "on_hand_units")
        reorder = _parse_units(record["reorder_level"], line, errors, "reorder_level")
        if len(errors) > error_count or on_hand is None or reorder is None:
            continue
        if sku in first_line:
            errors.append(
                f"line {line}: duplicate sku '{sku}' (first seen on line {first_line[sku]})"
            )
            continue
        first_line[sku] = line
        records[sku] = StockRecord(on_hand_units=on_hand, reorder_level=reorder)

    if errors:
        raise InputDataError(path.name, errors)
    return records

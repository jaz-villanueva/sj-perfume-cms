"""Loader validation and gap filling, on synthetic files only."""

from __future__ import annotations

import numpy as np
import pytest

from sjpt_forecasting.loader import InputDataError, load_on_hand_csv, load_sales_csv
from synthetic import ON_HAND_HEADER, SALES_HEADER, week


def test_valid_file_loads_and_fills_gaps_with_zero(write_csv):
    path = write_csv(
        "sales.csv",
        SALES_HEADER,
        [
            ["PERF-A", week(0).isoformat(), "4"],
            ["PERF-A", week(1).isoformat(), "5"],
            ["PERF-A", week(3).isoformat(), "7"],
            ["PERF-B", week(0).isoformat(), "2"],
            ["PERF-B", week(1).isoformat(), "3"],
        ],
    )
    history = load_sales_csv(path)

    assert history.as_of_week == week(3)
    product_a = history.products["PERF-A"]
    assert product_a.units.tolist() == [4.0, 5.0, 0.0, 7.0]
    assert product_a.is_gap.tolist() == [False, False, True, False]
    assert product_a.gap_weeks == 1
    assert product_a.first_week == week(0)
    assert product_a.last_sale_week == week(3)
    assert product_a.week_starts() == [week(0), week(1), week(2), week(3)]


def test_weeks_after_a_product_last_sale_are_zero_filled_to_the_as_of_week(write_csv):
    path = write_csv(
        "sales.csv",
        SALES_HEADER,
        [
            ["PERF-A", week(0).isoformat(), "4"],
            ["PERF-A", week(3).isoformat(), "7"],
            ["PERF-B", week(0).isoformat(), "2"],
            ["PERF-B", week(1).isoformat(), "3"],
        ],
    )
    product_b = load_sales_csv(path).products["PERF-B"]

    assert product_b.units.tolist() == [2.0, 3.0, 0.0, 0.0]
    assert product_b.is_gap.tolist() == [False, False, True, True]
    assert product_b.last_sale_week == week(1)


def test_products_start_at_their_first_recorded_week(write_csv):
    path = write_csv(
        "sales.csv",
        SALES_HEADER,
        [
            ["OLD", week(0).isoformat(), "1"],
            ["NEW", week(2).isoformat(), "9"],
        ],
    )
    history = load_sales_csv(path)

    assert history.products["NEW"].units.tolist() == [9.0]
    assert history.products["OLD"].n_weeks == 3


def test_bad_calendar_date_is_reported_with_its_line_number(write_csv):
    path = write_csv(
        "sales.csv",
        SALES_HEADER,
        [
            ["PERF-A", "2026-01-05", "4"],
            ["PERF-A", "2026-13-01", "5"],
        ],
    )
    with pytest.raises(InputDataError) as info:
        load_sales_csv(path)

    assert info.value.errors == ["line 3: week_start '2026-13-01' is not a valid calendar date"]


def test_non_iso_date_format_is_rejected(write_csv):
    path = write_csv("sales.csv", SALES_HEADER, [["PERF-A", "05/01/2026", "4"]])
    with pytest.raises(InputDataError) as info:
        load_sales_csv(path)

    assert info.value.errors == ["line 2: week_start '05/01/2026' is not an ISO date (YYYY-MM-DD)"]


def test_non_monday_date_is_rejected(write_csv):
    path = write_csv("sales.csv", SALES_HEADER, [["PERF-A", "2026-01-06", "4"]])
    with pytest.raises(InputDataError) as info:
        load_sales_csv(path)

    assert info.value.errors == ["line 2: week_start 2026-01-06 is a Tuesday, not a Monday"]


def test_duplicate_sku_and_week_is_rejected(write_csv):
    path = write_csv(
        "sales.csv",
        SALES_HEADER,
        [
            ["PERF-A", week(0).isoformat(), "4"],
            ["PERF-B", week(0).isoformat(), "1"],
            ["PERF-A", week(0).isoformat(), "6"],
        ],
    )
    with pytest.raises(InputDataError) as info:
        load_sales_csv(path)

    assert info.value.errors == [
        "line 4: duplicate sku 'PERF-A' for week 2026-01-05 (first seen on line 2)"
    ]


def test_same_sku_in_different_weeks_is_not_a_duplicate(write_csv):
    path = write_csv(
        "sales.csv",
        SALES_HEADER,
        [
            ["PERF-A", week(0).isoformat(), "4"],
            ["PERF-A", week(1).isoformat(), "4"],
        ],
    )
    assert load_sales_csv(path).products["PERF-A"].units.tolist() == [4.0, 4.0]


def test_negative_units_are_rejected(write_csv):
    path = write_csv("sales.csv", SALES_HEADER, [["PERF-A", week(0).isoformat(), "-3"]])
    with pytest.raises(InputDataError) as info:
        load_sales_csv(path)

    assert info.value.errors == ["line 2: units must be non-negative (got -3)"]


def test_fractional_and_blank_units_are_rejected(write_csv):
    path = write_csv(
        "sales.csv",
        SALES_HEADER,
        [
            ["PERF-A", week(0).isoformat(), "1.5"],
            ["PERF-A", week(1).isoformat(), ""],
        ],
    )
    with pytest.raises(InputDataError) as info:
        load_sales_csv(path)

    assert info.value.errors == [
        "line 2: units '1.5' is not a whole number",
        "line 3: units is blank",
    ]


def test_all_problems_are_reported_together_with_line_numbers(write_csv):
    path = write_csv(
        "sales.csv",
        SALES_HEADER,
        [
            ["", week(0).isoformat(), "4"],
            ["PERF-A", "2026-01-07", "-1"],
            ["PERF-B", week(0).isoformat(), "2"],
        ],
    )
    with pytest.raises(InputDataError) as info:
        load_sales_csv(path)

    assert len(info.value.errors) == 3
    assert info.value.errors[0] == "line 2: sku is blank"
    assert info.value.errors[1].startswith("line 3: week_start 2026-01-07 is a Wednesday")
    assert info.value.errors[2] == "line 3: units must be non-negative (got -1)"


def test_missing_required_column_is_rejected(write_csv):
    path = write_csv("sales.csv", ["sku", "week_start"], [["PERF-A", week(0).isoformat()]])
    with pytest.raises(InputDataError) as info:
        load_sales_csv(path)

    assert "missing required column(s): units" in info.value.errors[0]


def test_file_with_no_data_rows_is_rejected(write_csv):
    path = write_csv("sales.csv", SALES_HEADER, [])
    with pytest.raises(InputDataError) as info:
        load_sales_csv(path)

    assert info.value.errors == ["no data rows found"]


def test_optional_revenue_is_accepted_when_valid(write_csv):
    path = write_csv(
        "sales.csv",
        SALES_HEADER + ["revenue"],
        [
            ["PERF-A", week(0).isoformat(), "4", "123.45"],
            ["PERF-A", week(1).isoformat(), "5", ""],
        ],
    )
    assert load_sales_csv(path).products["PERF-A"].units.tolist() == [4.0, 5.0]


def test_invalid_revenue_is_rejected(write_csv):
    path = write_csv(
        "sales.csv",
        SALES_HEADER + ["revenue"],
        [
            ["PERF-A", week(0).isoformat(), "4", "-1"],
            ["PERF-A", week(1).isoformat(), "5", "abc"],
        ],
    )
    with pytest.raises(InputDataError) as info:
        load_sales_csv(path)

    assert info.value.errors == [
        "line 2: revenue must be non-negative (got -1)",
        "line 3: revenue 'abc' is not a number",
    ]


def test_utf8_byte_order_mark_and_header_spacing_are_tolerated(tmp_path):
    path = tmp_path / "sales.csv"
    path.write_text(
        f"﻿SKU , week_start ,units\nPERF-A,{week(0).isoformat()},4\n", encoding="utf-8"
    )
    assert load_sales_csv(path).products["PERF-A"].units.tolist() == [4.0]


def test_on_hand_file_loads(write_csv):
    path = write_csv(
        "on_hand.csv",
        ON_HAND_HEADER,
        [["PERF-A", "40", "30"], ["PERF-B", "0", "5"]],
    )
    records = load_on_hand_csv(path)

    assert records["PERF-A"].on_hand_units == 40
    assert records["PERF-A"].reorder_level == 30
    assert records["PERF-B"].on_hand_units == 0


def test_on_hand_file_rejects_negative_duplicate_and_missing_columns(write_csv):
    path = write_csv(
        "on_hand.csv",
        ON_HAND_HEADER,
        [["PERF-A", "-1", "30"], ["PERF-B", "5", "5"], ["PERF-B", "6", "5"]],
    )
    with pytest.raises(InputDataError) as info:
        load_on_hand_csv(path)

    assert info.value.errors == [
        "line 2: on_hand_units must be non-negative (got -1)",
        "line 4: duplicate sku 'PERF-B' (first seen on line 3)",
    ]

    no_reorder = write_csv("on_hand_missing.csv", ["sku", "on_hand_units"], [["PERF-A", "4"]])
    with pytest.raises(InputDataError) as info:
        load_on_hand_csv(no_reorder)
    assert "missing required column(s): reorder_level" in info.value.errors[0]


def test_loaded_units_are_float_arrays_ready_for_models(write_csv):
    path = write_csv("sales.csv", SALES_HEADER, [["PERF-A", week(0).isoformat(), "4"]])
    units = load_sales_csv(path).products["PERF-A"].units

    assert units.dtype == np.float64

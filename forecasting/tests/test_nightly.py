"""Tests for the nightly job's data shaping and storage (no database: the connection is a fake)."""

from __future__ import annotations

import re
from contextlib import contextmanager
from datetime import date, timedelta

from sjpt_forecasting.nightly import DATA_NOTE, run_records, save_forecast_run, write_sales_csv, write_stock_csv
from sjpt_forecasting.pipeline import run_pipeline

START = date(2026, 8, 3)  # a Monday


def sample_inputs(folder):
    sales = []
    for week in range(12):
        sales.append(("SJ-1", START + timedelta(weeks=week), 4 + week % 3))
        sales.append(("SJ-2", START + timedelta(weeks=week), 0 if week % 4 == 0 else 2))
    stock = [("SJ-1", 30, 5), ("SJ-2", 3, 5)]
    sales_path = folder / "sales.csv"
    stock_path = folder / "on_hand.csv"
    write_sales_csv(sales, sales_path)
    write_stock_csv(stock, stock_path)
    return sales_path, stock_path


def pipeline_run(folder):
    sales_path, stock_path = sample_inputs(folder)
    return run_pipeline(sales_path, stock_path, folder / "out", generated_at="2026-11-28T19:00:00Z")


def test_one_row_per_product_and_week_and_per_product_for_reorder(tmp_path):
    records = run_records(pipeline_run(tmp_path))
    assert {row[0] for row in records.forecasts} == {"SJ-1", "SJ-2"}
    assert len(records.forecasts) == 2 * 8  # 8 weeks ahead for each product
    assert len(records.reorder) == 2
    assert len(records.backtests) >= 2


def test_values_have_the_types_the_tables_expect(tmp_path):
    records = run_records(pipeline_run(tmp_path))
    sku, week_start, units, method, low_confidence, limitations = records.forecasts[0]
    assert isinstance(week_start, date) and week_start.weekday() == 0  # a Monday
    assert isinstance(units, float) and units >= 0
    assert isinstance(low_confidence, bool)
    assert isinstance(method, str) and method


def test_the_run_row_carries_the_time_horizon_and_the_data_note(tmp_path):
    run = run_records(pipeline_run(tmp_path)).run
    generated_at, as_of_week, horizon, lead_time, method_counts, basis_counts, data_note = run
    assert generated_at.isoformat() == "2026-11-28T19:00:00+00:00"
    assert as_of_week.weekday() == 0
    assert horizon == 8
    assert lead_time == 2
    assert '"' in method_counts and '"' in basis_counts  # stored as JSON text
    assert data_note == DATA_NOTE


class FakeCursor:
    def __init__(self, log):
        self.log = log

    def execute(self, sql, params=()):
        self.log.append((table_of(sql), 1, params))

    def executemany(self, sql, rows):
        self.log.append((table_of(sql), len(rows), rows))

    def fetchone(self):
        return (42,)


class FakeConn:
    def __init__(self):
        self.log = []

    @contextmanager
    def transaction(self):
        self.log.append("begin")
        yield
        self.log.append("commit")

    def cursor(self):
        return FakeCursor(self.log)


def table_of(sql):
    return re.search(r"into public\.(\w+)", sql).group(1)


def test_a_run_is_stored_in_one_transaction_with_its_rows(tmp_path):
    records = run_records(pipeline_run(tmp_path))
    conn = FakeConn()

    run_id = save_forecast_run(conn, records)

    assert run_id == 42
    assert conn.log[0] == "begin" and conn.log[-1] == "commit"
    writes = [entry for entry in conn.log if isinstance(entry, tuple)]
    assert [(table, count) for table, count, _ in writes] == [
        ("forecast_runs", 1),
        ("forecasts", len(records.forecasts)),
        ("reorder_suggestions", len(records.reorder)),
        ("forecast_backtests", len(records.backtests)),
    ]
    # Every child row points at the new run.
    for table, _, rows in writes[1:]:
        assert all(row[0] == 42 for row in rows), table

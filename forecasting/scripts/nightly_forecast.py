"""Nightly forecast job (FR-14, FR-15). Reads weekly sales and stock from the database, runs the
forecast pipeline, and stores the run in the forecast tables (supabase/drafts/forecast_tables.sql).

Setup, once the tables are in the database:
    pip install -e ".[job]"
    set FORECAST_DATABASE_URL to the session-pooler connection string (docs/backups.md)
    python scripts/nightly_forecast.py

Exit codes: 0 stored. 2 the input or a setting was rejected, so nothing was stored.
1 any other failure, for example the database could not be reached.
"""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

from sjpt_forecasting.loader import InputDataError
from sjpt_forecasting.nightly import run_records, save_forecast_run, write_sales_csv, write_stock_csv
from sjpt_forecasting.pipeline import run_pipeline

# Completed sales only. The current week is left out: it is not finished, so it would look like a fall in sales.
# Weeks start on Monday in Philippine time.
SALES_SQL = """
    select p.sku,
           date_trunc('week', s.sold_at at time zone 'Asia/Manila')::date as week_start,
           sum(i.quantity)::integer as units
      from public.sale_items i
      join public.sales s on s.id = i.sale_id
      join public.products p on p.id = i.product_id
     where s.status = 'completed'
       and date_trunc('week', s.sold_at at time zone 'Asia/Manila')
           < date_trunc('week', now() at time zone 'Asia/Manila')
     group by p.sku, date_trunc('week', s.sold_at at time zone 'Asia/Manila')
     order by p.sku, week_start
"""

STOCK_SQL = """
    select p.sku, coalesce(st.on_hand, 0)::integer as on_hand_units, p.reorder_level
      from public.products p
      left join public.product_stock st on st.product_id = p.id
     where p.is_active
     order by p.sku
"""


def main() -> int:
    url = os.environ.get("FORECAST_DATABASE_URL", "").strip()
    if not url:
        print("FORECAST_DATABASE_URL is not set. Nothing was stored.", file=sys.stderr)
        return 2

    import psycopg  # installed with the 'job' extra

    with psycopg.connect(url) as conn:
        sales = conn.execute(SALES_SQL).fetchall()
        stock = conn.execute(STOCK_SQL).fetchall()

        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            sales_path = tmp_dir / "sales.csv"
            stock_path = tmp_dir / "on_hand.csv"
            write_sales_csv(sales, sales_path)
            write_stock_csv(stock, stock_path)
            try:
                result = run_pipeline(sales_path, stock_path, tmp_dir / "out")
            except (InputDataError, ValueError) as error:
                print(f"Nothing stored: {error}", file=sys.stderr)
                return 2
            records = run_records(result)

        run_id = save_forecast_run(conn, records)

    print(
        f"stored forecast run {run_id}: {len(records.forecasts)} forecast rows, "
        f"{len(records.reorder)} reorder rows, {len(records.backtests)} backtest rows"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())

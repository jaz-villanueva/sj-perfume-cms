# Forecasting

**Owner:** Member 3 — Analytics, Forecasting & Infrastructure (Jaz Villanueva)

A Python package that turns weekly sales into an 8-week demand forecast per product, a backtest report, and advisory reorder suggestions. The app only displays the results.

**Current scope:** the package takes CSV files and writes CSV files, and makes no network calls. The nightly job (`scripts/nightly_forecast.py`) wraps it: it reads weekly sales and stock from the database, runs the package, and stores the run. The job is written and tested with a fake connection, but it has not run against a database yet (see [Nightly job](#nightly-job) and [Not built yet](#not-built-yet)).

## Requirements (SRS v1.2)

- **FR-14 Forecasting and trends:** estimate future sales or demand by product and period from historical data, with the horizon, assumptions and confidence or limitations.
- **FR-15 Stock-demand planning:** projected stock needs and advisory reorder suggestions, traceable to the forecast and current stock. Suggestions never place orders.
- **NFR-11 Forecast transparency:** label estimates, show the period and the generated date, and disclose data limitations. Flag low-confidence products (little history, gaps, one-off spikes).
- **NFR-12 Forecast evaluation:** measure accuracy on held-out history against a simple baseline, and report the method and the results.

## Model selection (SRS §5: not chosen yet)

The model is picked **after** reviewing the client's historical data, which is due as CSV. The pipeline applies a default selection so that outputs can be produced now. The default is labelled as pending the client data review in every output.

1. **Check the data:** how many weeks of history, how complete, how many products.
2. **Backtest candidates** with a rolling origin:
   - naive ("same as last week") as the baseline
   - 4-week moving average
   - simple exponential smoothing
   - Holt linear trend
   - a machine-learning model only if the data justifies it (not implemented)
3. **Compare** with MAE and WAPE, plus MASE against the naive baseline. Document the chosen method and its results.
4. **Horizon:** weekly for the next 8 weeks. The horizon is fixed at 8 weeks in this version; shorter horizons for thin data are not implemented.

## Running

```bash
python -m venv .venv
.venv/Scripts/activate        # Windows (macOS/Linux: source .venv/bin/activate)
pip install -e ".[dev]"
pytest
python -m sjpt_forecasting --sales sales.csv --on-hand on_hand.csv --out-dir out
```

Options:

- `--lead-time-weeks N`: supplier lead time for reorder suggestions. Default 2. Must be from 1 to 8, because the forecast horizon is 8 weeks.

Exit code 0 means success. Exit code 2 means an input or setting was rejected. In that case nothing is written, and the error lines are printed to stderr.

**Sample data for the Forecasts page.** `scripts/build_sample_forecasts.py` generates seeded synthetic weekly history for the five sample products, runs the pipeline on it, and writes `frontend/src/features/forecasts/forecastSample.json`. The history is not client data. Run it from this folder:

```bash
.venv\Scripts\python.exe scripts\build_sample_forecasts.py
```

## Inputs

**`sales.csv`**: one row per product and week.

| Column | Rules |
|---|---|
| `sku` | Required. Spaces are trimmed. Matching is case-sensitive. |
| `week_start` | Required. ISO date `YYYY-MM-DD`, and it must be a Monday. |
| `units` | Required. Whole number, 0 or more. |
| `revenue` | Optional. Non-negative number. It is validated but not used by the models yet. |

Rules:

- The same SKU and week may appear only once. Duplicates are rejected.
- All problems in a file are reported together, each with its line number. Line 1 is the header.
- Weeks missing between a product's first sale and the latest week in the file are filled with 0 units and counted as gap weeks.
- Weeks after a product's last sale, up to the latest week in the file, are also filled with 0 units and counted as gap weeks. This lets every product's forecast start from the same week.
- Files may use a UTF-8 byte-order mark (Excel "CSV UTF-8").

**`on_hand.csv`**: one row per product.

| Column | Rules |
|---|---|
| `sku` | Required. |
| `on_hand_units` | Required. Whole number, 0 or more. |
| `reorder_level` | Required. Whole number, 0 or more. |

## Outputs

All three files are written to `--out-dir`. They are created if missing.

**`forecasts.csv`** (one row per product and forecast week, 8 weeks each)

`sku, week_start, forecast_units, method, generated_at, horizon_weeks, label, low_confidence, limitations`

- `label` is always `estimate`.
- `generated_at` is the run time in UTC, in ISO 8601 format.
- `limitations` is the plain-language disclosure for the product, including the reasons for any low-confidence flag.

**`backtest.csv`** (one row per product and candidate method)

`sku, candidate, eval_weeks, mae, wape, mase, selected, selection_basis`

- `selected` is `True` for the method used in `forecasts.csv` for that product.
- `selection_basis` is one of `product_backtest`, `pooled_short_history` or `pooled_no_backtest` (see [Method selection](#method-selection)).
- A blank metric means it could not be computed (see the backtest definitions below).

**`reorder_suggestions.csv`** (one row per product that has a forecast)

`sku, method, lead_time_weeks, on_hand_units, reorder_level, forecast_lead_time_units, projected_stock_units, suggested_order_units, forecast_weeks_used, low_confidence, reason, generated_at, label`

- `label` is always `advisory`. Nothing in this package places, sends or records an order.
- A product with no on-hand record is listed, with blank suggestion fields and a reason.

## Method

**Candidates.** Each candidate takes a weekly series and returns the next weeks. Forecasts are clipped at zero.

- `naive`: repeat the last week.
- `ma4`: the mean of the last 4 weeks, repeated.
- `ses`: simple exponential smoothing, flat forecast.
- `holt`: Holt's linear trend.

SES and Holt are implemented in the package. Their smoothing parameters are chosen from a fixed grid (0.05 to 0.95 in steps of 0.05) by minimising the in-sample one-step squared error. Ties go to the smaller value, so results are reproducible. With fixed parameters, the recursions match `statsmodels.tsa.holtwinters` (the tests check this).

**Backtest (NFR-12).** Rolling origin, one week ahead:

- The last 8 weeks of each product's series are held out. Each held-out week is forecast from all the weeks before it, starting with at least 4 training weeks.
- **MAE**: mean absolute error, in units per week.
- **WAPE**: sum of absolute errors divided by the sum of actual units. Blank when the held-out actual units sum to zero.
- **MASE**: MAE divided by the mean absolute week-on-week change in the history before the held-out weeks. This is the scale the naive method achieves on that history. Below 1 means the candidate beats naive. Blank when that scale is zero.

**Method selection.**

- A product with at least 12 weeks of history uses the candidate with the lowest WAPE on its own backtest.
- A product with fewer than 12 weeks, or with no usable backtest, uses one pooled method: the candidate with the lowest WAPE over all products' backtest points.
- If two candidates tie, the simpler one wins (naive, then ma4, ses, holt).

The selection is a default. Every output says it is pending the client data review (SRS section 5).

## Low-confidence flags (NFR-11)

A product is flagged `low_confidence` if any of these holds:

- Fewer than 12 weeks of history.
- More than 30% of its weeks have zero units. Gap weeks count as zero.
- A one-off spike: a week with more than 3 times the median of the prior 8 weeks. This check runs only where 8 prior weeks exist, and it covers the whole history.

## Reorder suggestions (FR-15)

For each product with an on-hand record:

```
lead_time_demand      = sum of forecast units for the first L weeks (L = lead time)
projected_stock       = max(0, on_hand_units - lead_time_demand)
suggested_order_units = max(0, ceil(reorder_level + lead_time_demand - on_hand_units))
```

The reason text gives the projected stock, the forecast weeks used, the reorder level and the suggestion. If forecast demand exceeds on-hand stock within the lead time, it says so.

**This formula is provisional.** The SRS v1.0 formula was "forecast demand over lead time + review period + safety stock − available stock (never below 0)". The README asks for that formula to be confirmed with the client before it is built. The formula above uses only the inputs the brief specifies. The review period and safety stock are not modelled yet.

## Decisions to confirm

These defaults were chosen when building the pipeline. Each one is a single constant or function, so it can change easily.

- **Lead time:** default 2 weeks, limited to 1 to 8 by the 8-week horizon. If real lead times exceed 8 weeks, the horizon has to be extended.
- **Low-confidence thresholds:** 12 weeks, 30% zero weeks, 3 times the prior 8-week median (`src/sjpt_forecasting/config.py`).
- **Trailing zero-fill:** weeks after a product's last sale are filled with zeros up to the latest week in the file. The brief only mentioned gaps inside a product's range.
- **Spike rule:** it covers the whole history, and a zero baseline counts, so a single sale after 8 zero weeks is flagged.
- **Pooled selection:** the pooled method uses all products' backtest points, including short-history products.
- **Reorder formula:** provisional (see above).

## Nightly job

`scripts/nightly_forecast.py` runs every night at 03:00 PHT from `.github/workflows/forecast.yml`. It does nothing until the repository variable `FORECAST_ENABLED` is `true`.

1. Reads completed sales per product and Monday week, in Philippine time. The current week is left out, because it is not finished.
2. Reads units on hand and reorder levels for active products.
3. Runs the same pipeline as the CSV command above.
4. Stores the run, its forecast rows, reorder suggestions and backtest results in one transaction (`forecast_runs` and related tables). If the input is rejected, nothing is stored.

Setup (after the tables are approved and migrated): `pip install -e ".[job]"`, then set `FORECAST_DATABASE_URL` to the session-pooler connection string. See [docs/backups.md](../docs/backups.md) for where the connection string comes from.

Exit codes: 0 stored; 2 input or setting rejected (nothing stored); 1 other failure, such as the database being unreachable.

## Not built yet

- **Real results:** the nightly job has not run against a database. Until the client's sales history is loaded, it can only store estimates from whatever sales are in the database.
- **Final model choice:** pending the client's data review (SRS §5).
- **Machine-learning candidate:** not implemented.
- **Shorter horizons** for thin data: the horizon is fixed at 8 weeks.

## Tests

`pytest` runs on synthetic data only. It makes no network calls and reads no client data. Every result is reproducible: the models are deterministic, and the test data is generated in code. `statsmodels` is a declared dependency (`tests/test_package.py` imports it), and the tests use it to cross-check the SES and Holt recursions. The forecasts themselves come from this package's own code.

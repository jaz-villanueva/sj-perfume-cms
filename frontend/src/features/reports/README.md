# Reports

**Owner:** Member 3 — Analytics, Forecasting & Infrastructure (Jaz Villanueva)

## Requirements (SRS v1.2)

- **FR-11 Dashboard and reports:** reports for sales, inventory, product performance and customer/reseller activity.
  - The Owner sees all reports; Staff see only the reports their role allows.
  - Report totals must match the underlying records.
  - CSV export is included. XLSX is not.
- **FR-2 Role-based access:** Owner-only operations are checked in the database, not only hidden in the UI. This is still open for these reports (see "Limitations").
- **NFR-5 (RA 10173):** the customer and reseller report and its CSV contain buyers' names. Treat downloaded files as personal data.

## What's on it

| Report | Who sees it | Shows |
|---|---|---|
| Sales by channel | Owner | Sales, units and revenue for walk-in, online and reseller, with a total row |
| Product performance | Owner | Units and revenue per product, biggest revenue first |
| Customer and reseller activity | Owner | Sales and revenue per customer or reseller. Walk-in sales with no customer are one row, so the rows add up to the total |
| Stock status | Owner and Staff | On hand and reorder level per product, marked Out of stock, Low stock or Normal. No money values |

The period picker (Owner only) sets the last 7, 30 or 90 days, or all time. The period starts at midnight, `days - 1` days before today, and runs up to now, the same rule as the dashboard. Stock status is a snapshot of current stock, so it has no period.

Voided sales never count toward any total.

**Stock rule:** Out of stock when nothing is on hand. Low stock when at or below the reorder level. Normal otherwise. This is the same rule and labels as the Products screen and the dashboard.

**Totals:** each total row is the sum of the rows above it, so the table and its CSV always add up.

## CSV

Each report has a **Download CSV** button. The file name gives the report, the period and the date, for example `sales-by-channel-last-30-days-2026-10-24.csv`.

- UTF-8 with a byte-order mark, so Excel reads non-English names correctly.
- Comma-separated, with CRLF line endings. Cells that hold a comma, a quote or a line break are quoted.
- Text that starts with `=`, `+`, `-`, `@`, a tab or a carriage return gets a leading apostrophe, so a spreadsheet does not run it as a formula.
- Money has two decimals and no peso sign, for example `9650.40`.

## Data

`reportUtils.js` does all the calculations. It works on the sale and stock objects returned by the read APIs, so the same code serves sample data now and the database later. Money is handled in centavos so sums stay exact.

- **Sample mode** (default): sample sales from the Sales module and sample stock from the Inventory module. The period opens on All time, because the sample dates are fixed in October 2026.
- **Database mode** (`VITE_USE_SAMPLE_DATA=false`): `salesApi.listSales()` and `inventoryApi.listInventory()`. Sales come from the 200 most recent sales (see Limitations).
- **Staff** only load the stock list. They never call `salesApi.listSales()`.

## Limitations

- **Sales list limit.** In database mode the sales reports use the 200 most recent sales (`SALES_LIST_LIMIT` in `trends/trendsUtils.js`). When that limit is reached the page warns that older sales are left out, so a longer period can be short. This matches the Trends page.
- **Owner-only is enforced in the screen only.** The sales reports are totalled in the browser from the sales list. Staff can already read sales on the Sales screen, so revenue is not protected at the database level yet. Staff who open this page do not see the sales reports or any money, but the database does not yet stop a Staff account from reading revenue through the API.
- **Sample data differs between modules.** The sample products in Sales, Products and Inventory do not match, so in sample mode the stock report and the sales reports can list different products.

## Still to do

- Owner-only report aggregates in Postgres (`sales_summary` and similar, as planned in `docs/api-contracts.md`), so totals are computed in the database and Staff cannot read revenue through the API (FR-2). When it exists, switch the page to it and keep the same rows and CSV.
- Totals computed in SQL, so they can be checked against the sales table, as the Trends page also plans.

## Files

| File | What it does |
|---|---|
| `ReportsPage.jsx` | Page layout, period picker, the four reports and their CSV buttons |
| `reportUtils.js` | Period rules, totals by channel, product and buyer, stock status, CSV output. Pure functions |
| `reports.module.css` | Reports styles |
| `reportUtils.test.js` | Synthetic fixtures: voided sales, period boundaries, per-product and per-buyer sums, stock status, CSV escaping |
| `ReportsPage.test.jsx` | Owner and Staff views, period picker, CSV download |

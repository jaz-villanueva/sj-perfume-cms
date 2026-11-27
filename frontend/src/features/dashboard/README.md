# Dashboard

**Owner:** Member 3 — Analytics, Forecasting & Infrastructure (Jaz Villanueva)

## Requirements (SRS v1.2)

- **FR-11 Dashboard and reports:** summaries of sales, inventory, product performance and customer/reseller activity. The Owner sees everything; Staff will see only the panels their role allows once roles exist (#1).
- **FR-6 Low-stock monitoring:** the stock watch panel lists products at or below their reorder level, using the same rule and labels as the Products screen.
- **FR-15:** reorder suggestions get a panel once forecasting is running (placeholder for now).

## What's on it

| Panel | Shows |
|---|---|
| Summary tiles | Revenue, number of sales, units sold, average sale, for the chosen period (7 / 30 / 90 days, all time) |
| Daily sales | Revenue per day as columns; point at or tab to a day for its total; "Show as a table" for the numbers |
| Sales by channel | Walk-in, online and reseller revenue |
| Top products | Best sellers by units |
| Customers & resellers | Top buyers by revenue (walk-in sales with no customer are left out) |
| Stock watch | Out-of-stock and low-stock products |
| Recent sales | The latest five sales, voided ones included |

Voided sales never count toward totals.

## Owner and Staff views

Revenue and money are for the Owner only (FR-11, matching the Reports page).

| Shown to Owner | Shown to Staff |
|---|---|
| Revenue and average sale tiles, daily sales chart | Hidden |
| Sales by channel in revenue, with sales count | Sales by channel as sales counts only |
| Top products: units and revenue | Top products: units only |
| Customers & resellers: sales and revenue | Customers & resellers: sales only |
| Recent sales with the total column | Recent sales without the total column |
| Sales, units sold, stock watch | Same as Owner |

The view is chosen from the signed-in role (`useAuth().role === 'owner'`). Any other value, including a role that has not loaded yet, gets the Staff view.

**Limitation:** the hiding happens in the page. In database mode, `dashboard_summary` still returns revenue to any signed-in member, because the sales read policy lets Staff read sales. Real Owner-only enforcement needs an Owner-only database function or policy (`supabase/`, see the Reports README).

## Data

`dashboardApi.js` returns one object for every panel.

- **Sample mode** (default): built from the Sales module's sample data, so the Dashboard and the Sales screen always agree. Products without their own reorder level use 5, the Products screen's default.
- **Database mode** (`VITE_USE_SAMPLE_DATA=false`): reads `dashboard_summary` and `low_stock` (contract in `docs/api-contracts.md`).

## Files

| File | What it does |
|---|---|
| `DashboardPage.jsx` | Page layout, period picker |
| `dashboardApi.js` | Data source (sample or database) |
| `dashboardUtils.js` | Totals and breakdowns, in centavos so sums stay exact |
| `*.jsx` panels | One component per panel |
| `dashboard.module.css` | Dashboard styles |

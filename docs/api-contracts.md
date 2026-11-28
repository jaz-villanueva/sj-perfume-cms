# API contracts

The "API" is Supabase:

- **Reads** go through tables and views behind row-level security, using supabase-js.
- **Writes that touch more than one row** go through Postgres functions, called as RPCs. The browser never writes to stock or sales tables directly.

> **Status: proposed.** Signatures are agreed here *before* either side implements them, so modules can work in parallel against stubs. Change them only through a pull request that every affected owner reviews.

## Conventions

- Function names are `verb_noun` in `public`, `security definer`, with `set search_path = ''`.
- Arguments come in a single `jsonb` payload when there are more than three. The function returns the created row's id, or a `jsonb` result.
- Errors use `raise exception ... using errcode = '<code>'`, which PostgREST turns into these HTTP statuses:

  | Situation | errcode | HTTP |
  |---|---|---|
  | Not allowed for this role | `42501` | 403 |
  | Validation failed (e.g. insufficient stock, duplicate) | `P0001` with a `hint` the UI can show | 400 |
  | Not found | `P0002` | 404 |

## Planned functions

| Function | Owner | Used by | Purpose |
|---|---|---|---|
| `record_stock_movement(payload)` | Member 1 | Member 1 UI, imports | `payload = { product_id, kind: stock_in \| return \| adjustment, quantity, reason, reference }`; an adjustment may be negative and needs a reason; refuses to go below zero. Returns `{ movement_id, on_hand }`. A minimal version is in the base migration; Member 1 extends it |
| `record_sale(payload)` | Member 2 | Sales UI | One atomic sale. `payload = { channel, customer_id, reseller_id, lines: [{ product_id, quantity }] }`; prices are looked up in the function (retail, or reseller price for channel `reseller`). Returns `{ sale_id, sale_no, total }`; refuses with `P0001` if stock is short. Full contract: `frontend/src/features/sales/README.md` |
| `void_sale(p_sale_id, p_reason)` | Member 2 | Sales UI (Owner) | Owner only (`42501` otherwise); compensating movements; never deletes |
| `export_data_subject(p_kind, p_id)` / `anonymize_customer(p_id)` | Member 2 | Customers UI (Owner) | NFR-5. Owner only. Export returns `{ exported_at, kind, record, sales, note }` for a `customer` or `reseller` and is logged; anonymise erases a customer's name, mobile, e-mail and address, keeps the sales, returns `{ customer_id, anonymized_at, sales_kept }`. Full contract: `frontend/src/features/customers/README.md` |
| `update_my_profile(p_full_name)` | Shared | Users UI (everyone) | FR-3. Changes the caller's own name. Returns `{ id, full_name }` |
| `admin_apply_account_change(p_actor, p_user_id, p_action, p_full_name, p_email)` | Shared | `admin-users` Edge Function only (service role) | FR-3, FR-16. Profile side of the Owner's account actions (`update`, `deactivate`, `reactivate`, `delete`, `password_reset`); refuses non-Owner actors and non-Staff targets |
| `admin-users` Edge Function (`POST /functions/v1/admin-users`) | Shared | Users UI (Owner) | FR-3. Body `{ action: create \| update \| reset_password \| deactivate \| reactivate \| delete, userId, fullName, email, password }`; returns `{ account }` or `{ error }`. Contract: `supabase/functions/admin-users/handler.ts` |
| `audit_log` table | Shared | Audit log UI (Owner) | FR-17. Written by triggers only; Owner read-only; append-only |
| `import_batch(kind, rows)` | Member 3 | Imports UI | Validates every row, then commits the valid rows in one transaction |
| `public_catalog` view (`GET /rest/v1/public_catalog`) | Member 1 | Public catalog page (no login) | Approved product fields + availability label; readable by `anon` with the publishable key only |
| `trend_series(p_weeks, p_months)`, `sales_summary(p_days)` | Member 3, moved to migrations by Member 2 | Trends, Reports | FR-11. Owner-only peso totals (see Dashboard below). Further report RPCs stay Owner-only |

### Dashboard (FR-11, Member 3)

The dashboard calls these once the sample-data switch is off (`frontend/src/features/dashboard/dashboardApi.js`). They depend on the products, stock and sales tables from #1–#3.

Who sees what (decided 26 Nov 2026, blocker B2): peso totals are Owner-only in the database, not only in the browser. Staff still read individual sales and sale lines, because the Sales list and the customer and reseller sales histories (FR-7, FR-8) need them.

- `dashboard_summary(p_days int, p_chart_days int) returns jsonb` (**Owner only**; Staff get error `42501` with the hint "Only the Owner can see sales totals."). `p_days = 0` means all time. Voided sales never count. Returns:

  ```json
  {
    "summary":      { "revenue": "9150.00", "sales_count": 3, "units": 18, "average_sale": "3050.00" },
    "by_channel":   [{ "channel": "walk_in", "revenue": "850.00", "sales_count": 1 }],
    "daily":        [{ "day": "2026-10-14", "revenue": "850.00", "sales_count": 1 }],
    "top_products": [{ "product_id": 4, "sku": "SJ-000104", "name": "Citrus Bloom Body Mist", "units": 12, "revenue": "3500.00" }],
    "top_buyers":   [{ "kind": "reseller", "id": 1, "name": "Scents by Mia", "sales_count": 1, "revenue": "7600.00" }]
  }
  ```

  `daily` lists only days with sales, in PHT, for the last `p_chart_days` days; the app fills the empty days. Money is `numeric(12,2)` returned as strings.
- `staff_dashboard_summary(p_days int, p_chart_days int) returns jsonb` (Owner and Staff). Same periods and rules as `dashboard_summary`, but counts and units only: no revenue or average sale, and top buyers by number of sales. `dashboardApi.getDashboard` reads it for Staff (pass `role`, or it falls back after a `42501` from `dashboard_summary`) and returns the dashboard object with every money field `null`. Returns:

  ```json
  {
    "summary":      { "sales_count": 3, "units": 18 },
    "by_channel":   [{ "channel": "walk_in", "sales_count": 1 }],
    "daily":        [{ "day": "2026-10-14", "sales_count": 1, "units": 2 }],
    "top_products": [{ "product_id": 4, "sku": "SJ-000104", "name": "Citrus Bloom Body Mist", "units": 12 }],
    "top_buyers":   [{ "kind": "reseller", "id": 1, "name": "Scents by Mia", "sales_count": 1 }]
  }
  ```
- `trend_series(p_weeks int default 52, p_months int default 6) returns jsonb` (**Owner only**; Staff get `42501`). Completed sales per week (Monday start) and per calendar month, in PHT, ending with the current week and month. Every week and month is listed, with zeros when there were no sales. Returns:

  ```json
  {
    "weekly":  [{ "week_start": "2026-11-23", "sales_count": 3, "units": 18, "revenue": "9150.00" }],
    "monthly": [{ "month_start": "2026-11-01", "sales_count": 3, "units": 18, "revenue": "9150.00" }]
  }
  ```
- `sales_summary(p_days int default 0) returns jsonb` (**Owner only**; Staff get `42501`). Totals, sales by channel and product performance for the last `p_days` days (`0` = all time), with the same period rule as the dashboard. Channels with no sales are left out; products are listed by units, then revenue. Returns:

  ```json
  {
    "totals":     { "sales_count": 3, "revenue": "9150.00", "units": 18 },
    "by_channel": [{ "channel": "walk_in", "sales_count": 1, "revenue": "850.00" }],
    "by_product": [{ "product_id": 4, "sku": "SJ-000104", "name": "Citrus Bloom Body Mist", "units": 12, "revenue": "3500.00" }]
  }
  ```
- `low_stock` view: `id, sku, name, on_hand, reorder_level` for active products with `on_hand <= reorder_level` (FR-6). Readable by Owner and Staff.

Detailed payload schemas are added here in the pull request that implements each function. The OpenAPI 3 document required by NFR-12 is generated from this file at the end of the project.

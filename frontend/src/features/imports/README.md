# Data import

**Owner:** Member 3 — Analytics, Forecasting & Infrastructure (Jaz Villanueva)

## Requirements (SRS v1.2)

- **FR-13 Data import / migration (Should):** import products, customers, resellers, inventory and historical sales from agreed templates.
  - Missing, duplicate and invalid values are identified before anything is committed.
  - Imported records can be reconciled against the source data.
  - Whether import is in the final delivery is still open (SRS §11).

## What's on it

The page checks a CSV file against a template. It does not save anything yet (see *Commit path* below).

| Step | What it does |
|---|---|
| 1. Template | Downloads a CSV with the exact header row for products or customers, and lists the rules for each column |
| 2. File | Reads a `.csv` file (up to 5 MB). Missing required columns, or a template column repeated, block the file. Unknown columns are ignored and listed |
| 3. Reconciliation | Rows read, valid, invalid, duplicate within the file, duplicate against existing records, existing records checked, blank lines skipped. The page states the check: valid + invalid = rows read |
| Row preview | Every row with its status (Valid or Error), its values and its problems |
| Error report | A CSV of only the rows with errors: file row number, values as read, and the messages. Use it to fix the source file and reconcile |
| 4. Commit | Disabled. See *Commit path* |

## Rules

Each template column has its own rules. The full list is in `importUtils.js` (`IMPORT_TYPES`) and is shown on the page.

- **Products:** sku, name, brand, scent_family, size_ml, retail_price, reseller_price and reorder_level are required. size_ml is a whole number above 0. Prices are 0 or more with at most 2 decimals. reorder_level is a whole number, 0 or more. description is optional, up to 1000 characters.
- **Customers:** name, mobile, preferred_channel and consent are required. Mobile numbers are 11 digits starting with 09; `+63`, spaces and dashes are accepted. preferred_channel is `walk_in` or `online`. email is optional but must be valid when filled in. consent is `yes` or `no`; consent_date is optional (`YYYY-MM-DD`, not in the future).

Decisions:

- Row numbers match the spreadsheet: the header is row 1. Blank lines are skipped and counted separately.
- A row with any error is invalid. A duplicate is invalid as well, and every copy of a repeated SKU or mobile number is flagged. The page does not pick which copy to keep.
- SKUs are compared in capitals, and mobile numbers in the 09 form, the same way the Products and Customers pages store them.
- Header names are compared ignoring case and surrounding spaces. A byte-order mark (added by Excel) is ignored.
- `scent_family` is free text in the database, so it is required but not checked against a list.
- The download files start with a byte-order mark, so Excel on Windows shows names such as ñ correctly.

## Data

- Existing records come from `productsApi.listProducts()` and `customersApi.listCustomers()`. They are read only. The page does not change the Products or Customers modules.
- Sample mode (default): checks run against the sample records. The page says so.
- Duplicate checks use the active records that the read functions return. A SKU or mobile number that belongs to a deactivated record is not seen here. The database's unique constraint would still reject it at commit.

## Commit path (not built)

- The planned write path is `import_batch(kind, rows)` in `docs/api-contracts.md`. It validates every row and commits only the valid rows in one transaction. It is not written yet, and `import_batches` / `import_row_errors` are not in the migrations.
- `COMMIT_AVAILABLE` in `ImportsPage.jsx` is `false`, so the commit button stays disabled. Switch it on only together with the write path. Each valid row already carries its normalised values (`clean` in `analyzeImport`) for that path.
- **Consent for imported customers (blocker B3, decided 28 Nov 2026).** The customer template has `consent` and `consent_date` columns. Only rows with `consent` = yes are valid; a `no` row is rejected with a message to add that customer on the Customers screen once they agree. Each valid row's `clean.consent_at` is the consent date at midnight Philippine time, or `null` when the date is blank. When the commit path is built, a `null` consent date becomes the import time, and the page should ask the Owner to confirm that these customers agreed. This matches the Customers form and `customers.consent_at` (NOT NULL).

## Still to do

- The commit path (`import_batch`) and its batch and error tables.
- The historical sales template. A sale whose customer was rejected for consent is imported without a customer (walk-in or online), so totals and forecasts stay complete.
- Templates for resellers, inventory and historical sales (FR-13). Only products and customers are built.

## Notes

- Use `papaparse` for CSV parsing.
- The client's real data stays out of this repository; tests use synthetic fixtures only.

## Files

| File | What it does |
|---|---|
| `ImportsPage.jsx` | Page: type picker, template, file picker, reconciliation, row preview, error report, disabled commit |
| `importUtils.js` | Templates and rules, CSV parsing, header check, row validation, duplicate checks, summary, error report CSV |
| `importUtils.test.js` | Synthetic CSV tests for each rule, reconciliation counts and CSV escaping |
| `ImportsPage.test.jsx` | Page tests: template link, valid sample file, invalid file, header refusal, commit disabled |
| `imports.module.css` | Import styles |
| `routes.js` | The `/imports` route and its navigation entry |

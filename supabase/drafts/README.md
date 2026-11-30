# Drafts (not applied)

Files here are proposals for review. They are not migrations: `supabase db start` and
`supabase test db` in CI read only `supabase/migrations` and `supabase/tests`, so nothing in this
folder runs anywhere until someone moves it there.

| File | Status | Needs |
|---|---|---|
| `owner_only_sales_functions.sql` | Merged to `main` as `supabase/migrations/20261126120000_owner_only_sales_totals.sql`, and CI's database tests passed (PR #30). This copy is kept for reference only. | Nothing. |
| `public_catalog_view.sql` | Draft, untested (DEF-04). The `public_catalog` view that the public catalog reads. Staging already has it, but no migration creates it. | Robin Louis Putong compares it with the staging definition. Then it moves to `supabase/migrations` with a pgTAP test. |
| `import_batch.sql` | Draft, untested. The commit path for data import: `import_batches`, `import_row_errors` and `import_batch(kind, rows)`. The import page's commit button stays off until this is merged. | Owner approval (the import scope is still open in SRS §11). Then it moves to `supabase/migrations` with a pgTAP test, and `COMMIT_AVAILABLE` is switched on in `ImportsPage.jsx`. |

| `forecast_tables.sql` | Moved to `supabase/migrations/20261128130000_forecast_tables.sql`, with a pgTAP test in `supabase/tests/database/06_forecast_tables.test.sql`. Already run by hand on staging. | Nothing here. Staging's migration history still needs version `20261128130000` recorded. |
| `catalog_messages.sql` | Draft, untested. The contact and feedback table for the public Catalog, and `submit_catalog_message()`, the only way a visitor can send one. Owner-only reading (RLS). The Catalog form and the Messages page show "not available yet" until this is applied. | Owner approval to apply it, then it moves to `supabase/migrations` with a pgTAP test. |

No database has run these drafts. Docker is not installed here, so they cannot be tested locally. CI tests
them only after they are moved into `supabase/migrations`, so each one needs that run before it is used.

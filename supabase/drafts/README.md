# Drafts (not applied)

Files here are proposals for review. They are not migrations: `supabase db start` and
`supabase test db` in CI read only `supabase/migrations` and `supabase/tests`, so nothing in this
folder runs anywhere until someone moves it there.

| File | Status | Needs |
|---|---|---|
| `owner_only_sales_functions.sql` | Draft, untested. `trend_series` and `sales_summary`, both Owner-only (`is_owner()`). Not run against a database (Docker not installed, blocker B4). | Review with James Earl Cugal (blocker B2) and Robin; approval to add to `supabase/migrations`; a local or CI database run. |

## Open questions for the review

- The Trends page is visible to Staff and shows revenue per week. If `trend_series` becomes Owner-only, the page has to hide the revenue columns for Staff, as the dashboard does.
- `dashboard_summary` still returns revenue to any signed-in member. The dashboard hides it in the page only. A Staff version, or an Owner check, is needed to close blocker B2.

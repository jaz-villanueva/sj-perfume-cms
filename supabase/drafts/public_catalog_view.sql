-- DRAFT, NOT APPLIED. DEF-04: the public catalog view that the catalog page reads (FR-12).
--
-- Staging serves this view, but no migration creates it. This draft is written from the columns that
-- frontend/src/features/catalog/catalogApi.js reads and from docs/api-contracts.md. Robin Louis Putong
-- (catalog) must compare it with the staging definition before it moves into supabase/migrations.
--
-- Rules:
--   * Only active products that are marked show_in_catalog are listed.
--   * Cost prices and reseller prices are not included.
--   * availability uses the same rule as the Products screen and the dashboard:
--     out-of-stock when nothing is on hand, low-stock at or below the reorder level, in-stock otherwise.
--   * The view runs with its owner's rights, so anonymous visitors can read these columns and nothing
--     else. The base tables stay closed to anon.

create or replace view public.public_catalog as
select
  p.id,
  p.name,
  p.brand,
  p.scent_family,
  p.size_ml,
  p.description,
  p.retail_price,
  p.photo_path,
  case
    when coalesce(s.on_hand, 0) <= 0 then 'out-of-stock'
    when coalesce(s.on_hand, 0) <= p.reorder_level then 'low-stock'
    else 'in-stock'
  end as availability
from public.products p
left join public.product_stock s on s.product_id = p.id
where p.is_active
  and p.show_in_catalog;

comment on view public.public_catalog is
  'Public catalog (FR-12). Approved product fields and an availability label only; readable with the publishable key.';

revoke all on public.public_catalog from public, anon, authenticated;
grant select on public.public_catalog to anon, authenticated;

-- DRAFT, NOT APPLIED. The commit path for data import (FR-13), as described in
-- frontend/src/features/imports/README.md ("Commit path") and docs/api-contracts.md (import_batch).
--
-- The page has already checked the file. This function commits the rows that pass the database's own rules
-- and records every row that does not. Each row is tried on its own, so a bad row never blocks the others.
-- Duplicate SKUs and mobile numbers are refused by the unique keys, both against existing records and within
-- the file (the second copy is the one refused). Only the Owner can run it.
--
-- Rows are the clean values from importUtils.js (cleanOf):
--   products:  { sku, name, brand, scent_family, size_ml, retail_price, reseller_price, reorder_level, description }
--   customers: { name, mobile, email, address, preferred_channel, consent_at }
--              consent_at is null when the file had no consent date; the import time is then used (see README).
-- The page's commit button stays disabled (COMMIT_AVAILABLE = false) until this is in supabase/migrations.

create table public.import_batches (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('products', 'customers')),
  rows_read integer not null check (rows_read >= 0),
  rows_committed integer not null check (rows_committed >= 0),
  rows_rejected integer not null check (rows_rejected >= 0),
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.import_row_errors (
  id bigint generated always as identity primary key,
  batch_id bigint not null references public.import_batches (id) on delete cascade,
  file_row integer not null check (file_row >= 2), -- row 1 is the header
  message text not null
);

alter table public.import_batches enable row level security;
alter table public.import_row_errors enable row level security;

create policy "Owner reads import batches" on public.import_batches
  for select to authenticated using (public.is_owner());

create policy "Owner reads import errors" on public.import_row_errors
  for select to authenticated using (public.is_owner());

revoke all on public.import_batches, public.import_row_errors from public, anon, authenticated;
grant select on public.import_batches, public.import_row_errors to authenticated;

create function public.import_batch(p_kind text, p_rows jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_row jsonb;
  v_index integer := 0;
  v_read integer;
  v_committed integer := 0;
  v_errors jsonb := '[]'::jsonb;
  v_message text;
  v_batch_id bigint;
begin
  if not public.is_owner() then
    raise exception 'Only the Owner can import data' using errcode = '42501';
  end if;
  if p_kind not in ('products', 'customers') then
    raise exception 'Unknown import type' using errcode = '22023';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Rows must be a list' using errcode = '22023';
  end if;

  v_read := jsonb_array_length(p_rows);

  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_index := v_index + 1;
    begin
      if p_kind = 'products' then
        insert into public.products (sku, name, brand, scent_family, size_ml, retail_price, reseller_price, reorder_level, description)
        values (
          v_row->>'sku', v_row->>'name', v_row->>'brand', v_row->>'scent_family',
          (v_row->>'size_ml')::integer, (v_row->>'retail_price')::numeric(12, 2), (v_row->>'reseller_price')::numeric(12, 2),
          (v_row->>'reorder_level')::integer, nullif(v_row->>'description', '')
        );
      else
        insert into public.customers (name, mobile, email, address, preferred_channel, consent_at)
        values (
          v_row->>'name', v_row->>'mobile', nullif(v_row->>'email', ''), nullif(v_row->>'address', ''),
          v_row->>'preferred_channel', coalesce(nullif(v_row->>'consent_at', '')::timestamptz, now())
        );
      end if;
      v_committed := v_committed + 1;
    exception
      when unique_violation then
        v_message := case when p_kind = 'products'
          then 'SKU already exists in the product list.'
          else 'Mobile number already belongs to another customer.' end;
        v_errors := v_errors || jsonb_build_array(jsonb_build_object('row', v_index + 1, 'message', v_message));
      when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
        v_errors := v_errors || jsonb_build_array(jsonb_build_object('row', v_index + 1, 'message', 'A value in this row is not valid.'));
      when others then
        v_errors := v_errors || jsonb_build_array(jsonb_build_object('row', v_index + 1, 'message', 'This row could not be saved.'));
    end;
  end loop;

  insert into public.import_batches (kind, rows_read, rows_committed, rows_rejected)
  values (p_kind, v_read, v_committed, v_read - v_committed)
  returning id into v_batch_id;

  insert into public.import_row_errors (batch_id, file_row, message)
  select v_batch_id, (e->>'row')::integer, e->>'message'
    from jsonb_array_elements(v_errors) as e;

  return jsonb_build_object(
    'batch_id', v_batch_id,
    'rows_read', v_read,
    'committed', v_committed,
    'rejected', v_read - v_committed,
    'errors', v_errors
  );
end;
$$;

revoke execute on function public.import_batch(text, jsonb) from public, anon;
grant execute on function public.import_batch(text, jsonb) to authenticated;

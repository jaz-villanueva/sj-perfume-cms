-- Forecast tables and latest_forecast() (FR-14, FR-15, NFR-11, NFR-12). Stores the nightly forecast and
-- reads it for the Forecast page and the dashboard's restock list. Tested in supabase/tests/database/06_forecast_tables.test.sql.
-- This was applied to the staging project by hand before the file was added here, so staging's migration
-- history must record version 20261128130000 as well.
--
-- The nightly job (forecasting/scripts/nightly_forecast.py) writes these tables over a direct database
-- connection, as the table owner, so no write policies are needed. Signed-in members (Owner and Staff)
-- can only read them. The tables hold units only, no peso amounts.
--
-- latest_forecast() returns the latest run in the same shape as the sample file
-- (frontend/src/features/forecasts/forecastSample.json), so the page needs no mapping.

create table public.forecast_runs (
  id bigint generated always as identity primary key,
  generated_at timestamptz not null,
  as_of_week date not null,
  horizon_weeks integer not null check (horizon_weeks between 1 and 8),
  lead_time_weeks integer not null check (lead_time_weeks between 1 and 8),
  method_counts jsonb not null default '{}'::jsonb,
  basis_counts jsonb not null default '{}'::jsonb,
  data_note text not null,
  created_at timestamptz not null default now()
);

create table public.forecasts (
  run_id bigint not null references public.forecast_runs (id) on delete cascade,
  sku text not null,
  week_start date not null,
  units numeric(10, 1) not null check (units >= 0),
  method text not null,
  low_confidence boolean not null,
  limitations text,
  primary key (run_id, sku, week_start)
);

create table public.reorder_suggestions (
  run_id bigint not null references public.forecast_runs (id) on delete cascade,
  sku text not null,
  method text not null,
  lead_time_weeks integer not null,
  on_hand_units integer not null,
  reorder_level integer not null,
  forecast_lead_time_units numeric(10, 1),
  projected_stock_units numeric(10, 1),
  suggested_order_units numeric(10, 1),
  forecast_weeks_used text,
  low_confidence boolean not null,
  reason text not null,
  label text not null,
  primary key (run_id, sku)
);

create table public.forecast_backtests (
  run_id bigint not null references public.forecast_runs (id) on delete cascade,
  sku text not null,
  candidate text not null,
  eval_weeks integer,
  mae numeric(12, 3),
  wape numeric(8, 4),
  mase numeric(8, 4),
  selected boolean not null,
  selection_basis text,
  primary key (run_id, sku, candidate)
);

alter table public.forecast_runs enable row level security;
alter table public.forecasts enable row level security;
alter table public.reorder_suggestions enable row level security;
alter table public.forecast_backtests enable row level security;

create policy "Members read forecast runs" on public.forecast_runs
  for select to authenticated using (public.is_member());
create policy "Members read forecasts" on public.forecasts
  for select to authenticated using (public.is_member());
create policy "Members read reorder suggestions" on public.reorder_suggestions
  for select to authenticated using (public.is_member());
create policy "Members read forecast backtests" on public.forecast_backtests
  for select to authenticated using (public.is_member());

revoke all on public.forecast_runs, public.forecasts, public.reorder_suggestions, public.forecast_backtests
  from public, anon, authenticated;
grant select on public.forecast_runs, public.forecasts, public.reorder_suggestions, public.forecast_backtests
  to authenticated;

create index forecasts_run_idx on public.forecasts (run_id);
create index reorder_suggestions_run_idx on public.reorder_suggestions (run_id);

-- The latest run as the Forecast page reads it. Null when no run has been stored yet.
create function public.latest_forecast()
returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  r public.forecast_runs%rowtype;
begin
  if not public.is_member() then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select * into r from public.forecast_runs order by generated_at desc, id desc limit 1;
  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'sample', false,
    'dataNote', r.data_note,
    'generatedAt', to_char(r.generated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'asOfWeek', r.as_of_week::text,
    'horizonWeeks', r.horizon_weeks,
    'leadTimeWeeks', r.lead_time_weeks,
    'methodCounts', r.method_counts,
    'basisCounts', r.basis_counts,
    'products', coalesce((
      select jsonb_agg(jsonb_build_object('sku', p.sku, 'name', p.name, 'onHand', coalesce(st.on_hand, 0), 'reorderLevel', p.reorder_level)
                       order by p.sku)
        from public.products p
        left join public.product_stock st on st.product_id = p.id
       where p.sku in (select f.sku from public.forecasts f where f.run_id = r.id)
    ), '[]'::jsonb),
    'forecasts', coalesce((
      select jsonb_object_agg(x.sku, x.body)
        from (
          select f.sku, jsonb_build_object(
                   'method', max(f.method),
                   'lowConfidence', bool_or(f.low_confidence),
                   'limitations', max(f.limitations),
                   'weeks', jsonb_agg(jsonb_build_object('weekStart', f.week_start::text, 'units', f.units) order by f.week_start)
                 ) as body
            from public.forecasts f
           where f.run_id = r.id
           group by f.sku
        ) x
    ), '{}'::jsonb),
    'reorder', coalesce((
      select jsonb_agg(jsonb_build_object(
               'sku', s.sku,
               'name', p.name,
               'method', s.method,
               'leadTimeWeeks', s.lead_time_weeks,
               'onHandUnits', s.on_hand_units,
               'reorderLevel', s.reorder_level,
               'forecastLeadTimeUnits', s.forecast_lead_time_units,
               'projectedStockUnits', s.projected_stock_units,
               'suggestedOrderUnits', s.suggested_order_units,
               'forecastWeeksUsed', s.forecast_weeks_used,
               'lowConfidence', s.low_confidence,
               'reason', s.reason,
               'label', s.label)
             order by s.sku)
        from public.reorder_suggestions s
        left join public.products p on p.sku = s.sku
       where s.run_id = r.id
    ), '[]'::jsonb),
    'backtest', coalesce((
      select jsonb_agg(jsonb_build_object(
               'sku', b.sku, 'candidate', b.candidate, 'evalWeeks', b.eval_weeks, 'mae', b.mae,
               'wape', b.wape, 'mase', b.mase, 'selected', b.selected, 'selectionBasis', b.selection_basis)
             order by b.sku, b.candidate)
        from public.forecast_backtests b
       where b.run_id = r.id
    ), '[]'::jsonb)
  );
end;
$$;

comment on function public.latest_forecast() is
  'Members only. The latest stored forecast run, in the shape the Forecast page reads. Null when there is none.';

revoke execute on function public.latest_forecast() from public, anon;
grant execute on function public.latest_forecast() to authenticated;

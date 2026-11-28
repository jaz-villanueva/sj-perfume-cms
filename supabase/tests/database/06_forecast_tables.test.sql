-- Forecast tables and latest_forecast() (FR-14, FR-15, NFR-12). Runs inside one transaction that is
-- rolled back. The forecast tables hold units only, so there are no money checks here.
begin;
create extension if not exists pgtap with schema extensions;

select plan(10);

-- ------------------------------------------------------------------ setup (as postgres)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'forecast.staff.test@example.com'),
  ('00000000-0000-0000-0000-0000000000f2', 'forecast.former.test@example.com');
update public.profiles set is_active = false where id = '00000000-0000-0000-0000-0000000000f2';

insert into public.products (sku, name, retail_price, reseller_price)
values ('FC-001', 'Forecast Test Perfume', 300, 250);

insert into public.forecast_runs (generated_at, as_of_week, horizon_weeks, lead_time_weeks, method_counts, basis_counts, data_note)
values ('2026-11-28T03:00:00Z', '2026-11-23', 8, 2, '{"ma4": 1}', '{"history": 1}', 'Test run');

insert into public.forecasts (run_id, sku, week_start, units, method, low_confidence, limitations)
select id, 'FC-001', '2026-11-30', 4.5, 'ma4', false, null from public.forecast_runs where data_note = 'Test run';

select is(
  (select count(*)::int from pg_class
    where relnamespace = 'public'::regnamespace
      and relname in ('forecast_runs', 'forecasts', 'reorder_suggestions', 'forecast_backtests')
      and relrowsecurity),
  4,
  'row-level security is on for all four forecast tables');

-- ------------------------------------------------------------------ anonymous visitors
set local role anon;
select throws_ok('select * from public.forecast_runs', '42501', null, 'anon cannot read forecast runs');
select throws_ok('select public.latest_forecast()', '42501', null, 'anon cannot call latest_forecast');
reset role;

-- ------------------------------------------------------------------ staff (an active member)
set local role authenticated;
set local request.jwt.claims to '{"sub": "00000000-0000-0000-0000-0000000000f1"}';
select is((select count(*)::int from public.forecast_runs where data_note = 'Test run'), 1,
  'staff can read the stored run');
select is((public.latest_forecast() ->> 'horizonWeeks')::int, 8, 'latest_forecast returns the latest run');
select is((public.latest_forecast() -> 'forecasts' -> 'FC-001' -> 'weeks' -> 0 ->> 'units')::numeric, 4.5,
  'latest_forecast returns the weekly units for each product');
select throws_ok(
  $$insert into public.forecast_runs (generated_at, as_of_week, horizon_weeks, lead_time_weeks, data_note)
    values (now(), current_date, 8, 2, 'not allowed')$$,
  '42501', null, 'staff cannot write forecast runs');
reset role;

-- ------------------------------------------------------------------ an inactive account
set local role authenticated;
set local request.jwt.claims to '{"sub": "00000000-0000-0000-0000-0000000000f2"}';
select throws_ok('select public.latest_forecast()', '42501', null, 'an inactive account cannot read the forecast');
select is((select count(*)::int from public.forecasts), 0, 'an inactive account sees no forecast rows');
reset role;

-- ------------------------------------------------------------------ no stored run yet
delete from public.forecast_runs where data_note = 'Test run';
set local role authenticated;
set local request.jwt.claims to '{"sub": "00000000-0000-0000-0000-0000000000f1"}';
select ok(public.latest_forecast() is null, 'latest_forecast is null when no run has been stored');
reset role;

select * from finish();
rollback;

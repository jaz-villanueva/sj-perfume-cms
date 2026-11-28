-- Owner-only sales totals (FR-2, FR-11; blocker B2). Runs inside one transaction that is
-- rolled back. Expected counts are read from the tables, so the seed data doesn't change them.
begin;
create extension if not exists pgtap with schema extensions;

select plan(25);

-- ------------------------------------------------------------------ setup (as postgres)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner.test@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'staff.test@example.com'),
  ('00000000-0000-0000-0000-0000000000c3', 'former.staff@example.com');
update public.profiles set role = 'owner' where id = '00000000-0000-0000-0000-0000000000a1';
update public.profiles set is_active = false where id = '00000000-0000-0000-0000-0000000000c3';

insert into public.products (sku, name, retail_price, reseller_price)
values ('TOT-001', 'Totals Perfume', 300, 250), ('TOT-002', 'Totals Mist', 100, 80);
update public.product_stock set on_hand = 100
 where product_id in (select id from public.products where sku in ('TOT-001', 'TOT-002'));
insert into public.resellers (business_name, status) values ('Totals Reseller', 'active');
insert into public.customers (name, mobile) values ('Totals Customer', '09000000777');

create temp table ids as
select (select id from public.products where sku = 'TOT-001') as p1,
       (select id from public.products where sku = 'TOT-002') as p2,
       (select id from public.resellers where business_name = 'Totals Reseller') as r,
       (select id from public.customers where mobile = '09000000777') as c,
       (now() at time zone 'Asia/Manila')::date as today;
grant select on ids to anon, authenticated;

-- Filled in while signed in, then compared later.
create temp table saved (walk_in_sale_id bigint, revenue_today_before numeric);
grant select, insert, update on saved to authenticated;

-- ------------------------------------------------------------------ staff
set local role authenticated;
set local request.jwt.claims to '{"sub": "00000000-0000-0000-0000-0000000000b2"}';

insert into saved (walk_in_sale_id)
select (public.record_sale(jsonb_build_object('channel', 'walk_in', 'customer_id', (select c from ids),
  'lines', jsonb_build_array(jsonb_build_object('product_id', (select p1 from ids), 'quantity', 2)))) ->> 'sale_id')::bigint;
select public.record_sale(jsonb_build_object('channel', 'online',
  'lines', jsonb_build_array(jsonb_build_object('product_id', (select p2 from ids), 'quantity', 1))));
select public.record_sale(jsonb_build_object('channel', 'reseller', 'reseller_id', (select r from ids),
  'lines', jsonb_build_array(jsonb_build_object('product_id', (select p1 from ids), 'quantity', 40))));

select throws_ok('select public.dashboard_summary(0, 90)', '42501', null,
  'staff cannot read the revenue summary');
select throws_ok('select public.trend_series(52, 6)', '42501', null,
  'staff cannot read the revenue trends');
select throws_ok('select public.sales_summary(0)', '42501', null,
  'staff cannot read the sales report totals');
select ok(public.staff_dashboard_summary(0, 90)::text !~ '"(revenue|average_sale|total)"',
  'the staff summary has no peso amounts');
select is((public.staff_dashboard_summary(0, 90) -> 'summary' ->> 'sales_count')::int,
  (select count(*)::int from public.sales where status = 'completed'),
  'the staff summary counts completed sales');
select is((public.staff_dashboard_summary(0, 90) -> 'summary' ->> 'units')::int,
  (select coalesce(sum(i.quantity), 0)::int from public.sale_items i join public.sales s on s.id = i.sale_id
    where s.status = 'completed'),
  'the staff summary counts units sold');
select is(
  (select (e ->> 'sales_count')::int from jsonb_array_elements(public.staff_dashboard_summary(0, 90) -> 'by_channel') e
    where e ->> 'channel' = 'reseller'),
  (select count(*)::int from public.sales where status = 'completed' and channel = 'reseller'),
  'the staff summary counts sales by channel');
select is(
  (select (e ->> 'units')::int from jsonb_array_elements(public.staff_dashboard_summary(1, 90) -> 'top_products') e
    where e ->> 'sku' = 'TOT-001'),
  42, 'the staff summary lists top products by units');
select is(
  (select bool_and(e ? 'sales_count' and not e ? 'revenue') and count(*) > 0
     from jsonb_array_elements(public.staff_dashboard_summary(1, 90) -> 'top_buyers') e),
  true, 'the staff summary lists top buyers by number of sales, without money');
select is((select count(*)::int from public.sales where created_by = '00000000-0000-0000-0000-0000000000b2'), 3,
  'staff still read individual sales (FR-7, FR-8)');
reset role;

-- ------------------------------------------------------------------ deactivated staff and anon
set local role authenticated;
set local request.jwt.claims to '{"sub": "00000000-0000-0000-0000-0000000000c3"}';
select throws_ok('select public.staff_dashboard_summary(0, 90)', '42501', null,
  'a deactivated account cannot read the staff summary');
reset role;

set local role anon;
select throws_ok('select public.staff_dashboard_summary(0, 90)', '42501', null,
  'anon cannot read the staff summary');
select throws_ok('select public.sales_summary(0)', '42501', null, 'anon cannot read the sales report totals');
select throws_ok('select public.trend_series(52, 6)', '42501', null, 'anon cannot read the revenue trends');
reset role;

-- ------------------------------------------------------------------ owner
set local role authenticated;
set local request.jwt.claims to '{"sub": "00000000-0000-0000-0000-0000000000a1"}';

select is((public.dashboard_summary(0, 90) -> 'summary' ->> 'revenue')::numeric,
  (select coalesce(sum(total), 0) from public.sales where status = 'completed'),
  'the owner still gets the revenue summary');
select is((public.staff_dashboard_summary(0, 90) -> 'summary' ->> 'sales_count')::int,
  (public.dashboard_summary(0, 90) -> 'summary' ->> 'sales_count')::int,
  'the owner can read the staff summary too, and the counts agree');
select is(public.sales_summary(0) -> 'totals' ->> 'revenue',
  public.dashboard_summary(0, 90) -> 'summary' ->> 'revenue',
  'the sales report and the dashboard agree');
select is(
  (select e ->> 'revenue' || ' / ' || (e ->> 'units') from jsonb_array_elements(public.sales_summary(1) -> 'by_product') e
    where e ->> 'sku' = 'TOT-001'),
  '10600.00 / 42', 'the sales report totals each product at the price it was sold for');
select is(
  (select sum((e ->> 'sales_count')::int)::int from jsonb_array_elements(public.sales_summary(0) -> 'by_channel') e),
  (public.sales_summary(0) -> 'totals' ->> 'sales_count')::int,
  'the channels add up to the total');
select is(
  jsonb_array_length(public.trend_series(52, 6) -> 'weekly') || ' weeks, '
    || jsonb_array_length(public.trend_series(52, 6) -> 'monthly') || ' months',
  '52 weeks, 6 months', 'trends list every week and month, with or without sales');
select is(
  (select bool_and(extract(isodow from (e ->> 'week_start')::date) = 1)
     from jsonb_array_elements(public.trend_series(52, 6) -> 'weekly') e),
  true, 'trend weeks start on Monday');
select is(
  (select (e ->> 'revenue')::numeric from jsonb_array_elements(public.trend_series(52, 6) -> 'weekly') e
    where (e ->> 'week_start')::date = date_trunc('week', (select today from ids))::date),
  (select coalesce(sum(total), 0) from public.sales
    where status = 'completed'
      and (sold_at at time zone 'Asia/Manila')::date >= date_trunc('week', (select today from ids))::date),
  'this week''s trend total matches the completed sales');
select is(
  (select (e ->> 'revenue')::numeric from jsonb_array_elements(public.trend_series(52, 6) -> 'monthly') e
    where (e ->> 'month_start')::date = date_trunc('month', (select today from ids))::date),
  (select coalesce(sum(total), 0) from public.sales
    where status = 'completed'
      and (sold_at at time zone 'Asia/Manila')::date >= date_trunc('month', (select today from ids))::date),
  'this month''s trend total matches the completed sales');

update saved set revenue_today_before = (public.sales_summary(1) -> 'totals' ->> 'revenue')::numeric;
select public.void_sale((select walk_in_sale_id from saved), 'Test void');
select is((public.sales_summary(1) -> 'totals' ->> 'revenue')::numeric,
  (select revenue_today_before - 600 from saved),
  'a voided sale drops out of the sales report');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub": "00000000-0000-0000-0000-0000000000b2"}';
select is((public.staff_dashboard_summary(0, 90) -> 'summary' ->> 'sales_count')::int,
  (select count(*)::int from public.sales where status = 'completed'),
  'a voided sale drops out of the staff summary');
reset role;

select * from finish();
rollback;

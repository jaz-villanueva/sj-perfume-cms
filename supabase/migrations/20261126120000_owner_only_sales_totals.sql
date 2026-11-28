-- Owner-only sales totals (FR-2, FR-11; progress report blocker B2).
--
-- Until now the dashboard hid revenue from Staff in the browser only: dashboard_summary ran for
-- any signed-in member, so a Staff account could call it directly and read every peso total.
-- This migration moves the rule into the database:
--
--   dashboard_summary        Owner only. Same result as before.
--   staff_dashboard_summary  Owner and Staff. Counts and units only, no peso amounts.
--   trend_series             Owner only. Weekly and monthly totals for the Trends page.
--   sales_summary            Owner only. Totals, channels and products for the Reports page.
--
-- trend_series and sales_summary are Jaz Villanueva's drafts (supabase/drafts on
-- feature/sales-trends, 27 Nov 2026), moved here as written, with grants added, and tested.
--
-- Staff still read individual sales and sale lines. The Sales list, a customer's sales history
-- (FR-7) and a reseller's sales history (FR-8) need them, and the SRS lets Staff see those
-- records. So this closes the summary path; it does not hide the rows themselves.

-- ---------------------------------------------------------------------------------------------
-- dashboard_summary: Owner only. The query is unchanged from 20261024130000; only the role
-- check is new, so the body moves from SQL to PL/pgSQL.
-- ---------------------------------------------------------------------------------------------
create or replace function public.dashboard_summary(p_days integer default 0, p_chart_days integer default 90) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  if not public.is_owner() then
    raise exception 'owner only' using errcode = '42501', hint = 'Only the Owner can see sales totals.';
  end if;

  return (
    with today as (
      select (now() at time zone 'Asia/Manila')::date as d
    ),
    counted as (
      select sa.*, (sa.sold_at at time zone 'Asia/Manila')::date as sold_on
        from public.sales sa
       where sa.status = 'completed'
    ),
    period as (
      select c.* from counted c, today t
       where coalesce(p_days, 0) = 0 or c.sold_on > t.d - p_days
    ),
    items as (
      select i.*, p.sku, p.name from public.sale_items i join period s on s.id = i.sale_id join public.products p on p.id = i.product_id
    )
    select jsonb_build_object(
      'summary', (
        select jsonb_build_object(
          'revenue', coalesce(sum(total), 0)::numeric(12, 2)::text,
          'sales_count', count(*),
          'units', (select coalesce(sum(quantity), 0) from items),
          'average_sale', coalesce(round(avg(total), 2), 0)::numeric(12, 2)::text)
          from period),
      'by_channel', (
        select jsonb_agg(jsonb_build_object('channel', x.channel, 'revenue', x.revenue::text, 'sales_count', x.n) order by x.ord)
          from (select ch.channel, ch.ord, coalesce(sum(p.total), 0)::numeric(12, 2) as revenue, count(p.id) as n
                  from (values ('walk_in', 1), ('online', 2), ('reseller', 3)) as ch(channel, ord)
                  left join period p on p.channel = ch.channel
                 group by ch.channel, ch.ord) x),
      'daily', coalesce((
        select jsonb_agg(jsonb_build_object('day', x.sold_on::text, 'revenue', x.revenue::text, 'sales_count', x.n) order by x.sold_on)
          from (select c.sold_on, sum(c.total)::numeric(12, 2) as revenue, count(*) as n
                  from counted c, today t
                 where c.sold_on > t.d - coalesce(p_chart_days, 90)
                 group by c.sold_on) x), '[]'::jsonb),
      'top_products', coalesce((
        select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'sku', x.sku, 'name', x.name, 'units', x.units, 'revenue', x.revenue::text)
                         order by x.units desc, x.revenue desc)
          from (select product_id, sku, name, sum(quantity) as units, sum(line_total)::numeric(12, 2) as revenue
                  from items group by product_id, sku, name
                 order by units desc, revenue desc limit 5) x), '[]'::jsonb),
      'top_buyers', coalesce((
        select jsonb_agg(jsonb_build_object('kind', x.kind, 'id', x.id, 'name', x.name, 'sales_count', x.n, 'revenue', x.revenue::text)
                         order by x.revenue desc, x.n desc)
          from (select b.kind, b.id, b.name, count(*) as n, sum(b.total)::numeric(12, 2) as revenue
                  from (select 'reseller' as kind, r.id, r.business_name as name, p.total
                          from period p join public.resellers r on r.id = p.reseller_id
                        union all
                        select 'customer', c.id, c.name, p.total
                          from period p join public.customers c on c.id = p.customer_id) b
                 group by b.kind, b.id, b.name
                 order by revenue desc, n desc limit 5) x), '[]'::jsonb)
    )
  );
end;
$$;

comment on function public.dashboard_summary(integer, integer) is
  'Owner only. Sales totals for the dashboard; Staff use staff_dashboard_summary.';

-- ---------------------------------------------------------------------------------------------
-- staff_dashboard_summary: Owner and Staff. The same periods and rules as dashboard_summary
-- (Philippine time, voided sales never count), but counts and units only: no revenue, no
-- average sale, no top buyers.
-- ---------------------------------------------------------------------------------------------
create function public.staff_dashboard_summary(p_days integer default 0, p_chart_days integer default 90) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  if not public.is_member() then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  return (
    with today as (
      select (now() at time zone 'Asia/Manila')::date as d
    ),
    counted as (
      select sa.id, sa.channel, (sa.sold_at at time zone 'Asia/Manila')::date as sold_on
        from public.sales sa
       where sa.status = 'completed'
    ),
    period as (
      select c.* from counted c, today t
       where coalesce(p_days, 0) = 0 or c.sold_on > t.d - p_days
    ),
    items as (
      select i.sale_id, i.product_id, i.quantity, p.sku, p.name
        from public.sale_items i
        join period s on s.id = i.sale_id
        join public.products p on p.id = i.product_id
    )
    select jsonb_build_object(
      'summary', jsonb_build_object(
        'sales_count', (select count(*) from period),
        'units', (select coalesce(sum(quantity), 0) from items)),
      'by_channel', (
        select jsonb_agg(jsonb_build_object('channel', x.channel, 'sales_count', x.n) order by x.ord)
          from (select ch.channel, ch.ord, count(p.id) as n
                  from (values ('walk_in', 1), ('online', 2), ('reseller', 3)) as ch(channel, ord)
                  left join period p on p.channel = ch.channel
                 group by ch.channel, ch.ord) x),
      'daily', coalesce((
        select jsonb_agg(jsonb_build_object('day', x.sold_on::text, 'sales_count', x.n, 'units', x.units) order by x.sold_on)
          from (select c.sold_on, count(distinct c.id) as n, coalesce(sum(i.quantity), 0) as units
                  from counted c
                 cross join today t
                  left join public.sale_items i on i.sale_id = c.id
                 where c.sold_on > t.d - coalesce(p_chart_days, 90)
                 group by c.sold_on) x), '[]'::jsonb),
      'top_products', coalesce((
        select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'sku', x.sku, 'name', x.name, 'units', x.units)
                         order by x.units desc, x.name)
          from (select product_id, sku, name, sum(quantity) as units
                  from items group by product_id, sku, name
                 order by units desc, name limit 5) x), '[]'::jsonb),
      'top_buyers', coalesce((
        select jsonb_agg(jsonb_build_object('kind', x.kind, 'id', x.id, 'name', x.name, 'sales_count', x.n)
                         order by x.n desc, x.name)
          from (select b.kind, b.id, b.name, count(*) as n
                  from (select 'reseller' as kind, r.id, r.business_name as name
                          from period p
                          join public.sales sa on sa.id = p.id
                          join public.resellers r on r.id = sa.reseller_id
                        union all
                        select 'customer', c.id, c.name
                          from period p
                          join public.sales sa on sa.id = p.id
                          join public.customers c on c.id = sa.customer_id) b
                 group by b.kind, b.id, b.name
                 order by n desc, b.name limit 5) x), '[]'::jsonb)
    )
  );
end;
$$;

comment on function public.staff_dashboard_summary(integer, integer) is
  'Owner and Staff. Dashboard counts and units without peso amounts.';

-- ---------------------------------------------------------------------------------------------
-- trend_series and sales_summary: Owner only (Jaz Villanueva's drafts).
-- ---------------------------------------------------------------------------------------------
-- Weekly and monthly totals for the Trends page (api-contracts.md, report RPCs: trend_series).
-- Returns zero rows for weeks and months with no sales, so the chart has no gaps.
create function public.trend_series(p_weeks integer default 52, p_months integer default 6)
returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_now timestamp := now() at time zone 'Asia/Manila';
  v_this_week date := date_trunc('week', v_now)::date;
  v_this_month date := date_trunc('month', v_now)::date;
  v_weeks integer := greatest(coalesce(p_weeks, 52), 1);
  v_months integer := greatest(coalesce(p_months, 6), 1);
begin
  if not public.is_owner() then
    raise exception 'Only the Owner can read sales trends' using errcode = '42501';
  end if;

  return (
    with sold as (
      select (s.sold_at at time zone 'Asia/Manila')::date as sold_on,
             s.total,
             coalesce((select sum(i.quantity) from public.sale_items i where i.sale_id = s.id), 0) as units
        from public.sales s
       where s.status = 'completed'
    ),
    weekly as (
      select date_trunc('week', sold_on)::date as period_start,
             count(*) as n, sum(units) as units, sum(total) as revenue
        from sold
       group by 1
    ),
    monthly as (
      select date_trunc('month', sold_on)::date as period_start,
             count(*) as n, sum(units) as units, sum(total) as revenue
        from sold
       group by 1
    ),
    week_list as (
      select g::date as period_start
        from generate_series(v_this_week - (v_weeks - 1) * 7, v_this_week, interval '7 days') as g
    ),
    month_list as (
      select g::date as period_start
        from generate_series(v_this_month - make_interval(months => v_months - 1), v_this_month, interval '1 month') as g
    )
    select jsonb_build_object(
      'weekly', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'week_start', w.period_start::text,
                 'sales_count', coalesce(t.n, 0),
                 'units', coalesce(t.units, 0),
                 'revenue', coalesce(t.revenue, 0)::numeric(12, 2)::text)
               order by w.period_start)
          from week_list w left join weekly t on t.period_start = w.period_start
      ), '[]'::jsonb),
      'monthly', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'month_start', m.period_start::text,
                 'sales_count', coalesce(t.n, 0),
                 'units', coalesce(t.units, 0),
                 'revenue', coalesce(t.revenue, 0)::numeric(12, 2)::text)
               order by m.period_start)
          from month_list m left join monthly t on t.period_start = m.period_start
      ), '[]'::jsonb)
    )
  );
end;
$$;

-- Owner-only report totals for the Reports page: totals, sales by channel and product performance
-- for the last p_days days (0 = all time). Replaces the 200-sale list the page reads in database mode.
create function public.sales_summary(p_days integer default 0)
returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_today date := (now() at time zone 'Asia/Manila')::date;
begin
  if not public.is_owner() then
    raise exception 'Only the Owner can read sales reports' using errcode = '42501';
  end if;

  return (
    with counted as (
      select s.id, s.channel, s.total
        from public.sales s
       where s.status = 'completed'
         and (coalesce(p_days, 0) = 0 or (s.sold_at at time zone 'Asia/Manila')::date > v_today - p_days)
    ),
    items as (
      select i.product_id, i.quantity, i.line_total
        from public.sale_items i
        join counted c on c.id = i.sale_id
    )
    select jsonb_build_object(
      'totals', jsonb_build_object(
        'sales_count', (select count(*) from counted),
        'revenue', (select coalesce(sum(total), 0)::numeric(12, 2)::text from counted),
        'units', (select coalesce(sum(quantity), 0) from items)),
      'by_channel', coalesce((
        select jsonb_agg(jsonb_build_object('channel', x.channel, 'sales_count', x.n, 'revenue', x.revenue::text)
                         order by x.channel)
          from (select c.channel, count(*) as n, sum(c.total)::numeric(12, 2) as revenue
                  from counted c group by c.channel) x
      ), '[]'::jsonb),
      'by_product', coalesce((
        select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'sku', x.sku, 'name', x.name,
                                            'units', x.units, 'revenue', x.revenue::text)
                         order by x.units desc, x.revenue desc)
          from (select p.id as product_id, p.sku, p.name,
                       sum(i.quantity) as units, sum(i.line_total)::numeric(12, 2) as revenue
                  from items i join public.products p on p.id = i.product_id
                 group by p.id, p.sku, p.name) x
      ), '[]'::jsonb)
    )
  );
end;
$$;

comment on function public.trend_series(integer, integer) is
  'Owner only. Weekly and monthly sales totals for the Trends page.';
comment on function public.sales_summary(integer) is
  'Owner only. Totals, sales by channel and product performance for the Reports page.';

-- Callable by signed-in users only; each function checks the role itself.
revoke execute on function public.staff_dashboard_summary(integer, integer), public.trend_series(integer, integer),
  public.sales_summary(integer) from public, anon;
grant execute on function public.staff_dashboard_summary(integer, integer), public.trend_series(integer, integer),
  public.sales_summary(integer) to authenticated;

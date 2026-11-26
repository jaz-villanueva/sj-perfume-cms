-- Owner-only sales totals (FR-2, FR-11; progress report blocker B2).
--
-- Until now the dashboard hid revenue from Staff in the browser only: dashboard_summary ran for
-- any signed-in member, so a Staff account could call it directly and read every peso total.
-- This migration moves the rule into the database:
--
--   dashboard_summary        Owner only. Same result as before.
--   staff_dashboard_summary  Owner and Staff. Counts and units only, no peso amounts.
--   sales_report             Owner only. Peso totals for any date range, by day, week or month,
--                            for the Reports and Trends screens.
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
                 order by units desc, name limit 5) x), '[]'::jsonb)
    )
  );
end;
$$;

comment on function public.staff_dashboard_summary(integer, integer) is
  'Owner and Staff. Dashboard counts and units without peso amounts.';

-- ---------------------------------------------------------------------------------------------
-- sales_report: Owner only. Completed sales between two dates (inclusive, Philippine time),
-- grouped by day, week (Monday start) or month. Periods with no sales are left out; the app
-- fills them in, as with the dashboard chart.
-- ---------------------------------------------------------------------------------------------
create function public.sales_report(p_from date, p_to date, p_grain text default 'day') returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_grain text := lower(coalesce(nullif(btrim(p_grain), ''), 'day'));
begin
  if not public.is_owner() then
    raise exception 'owner only' using errcode = '42501', hint = 'Only the Owner can see sales reports.';
  end if;
  if p_from is null or p_to is null then
    raise exception 'dates required' using hint = 'Choose a start date and an end date.';
  end if;
  if p_from > p_to then
    raise exception 'invalid range' using hint = 'The start date must be on or before the end date.';
  end if;
  if v_grain not in ('day', 'week', 'month') then
    raise exception 'invalid grain' using hint = 'Group the report by day, week or month.';
  end if;

  return (
    with sel as (
      select sa.id, sa.channel, sa.total, (sa.sold_at at time zone 'Asia/Manila')::date as sold_on
        from public.sales sa
       where sa.status = 'completed'
         and sa.sold_at >= (p_from::timestamp at time zone 'Asia/Manila')
         and sa.sold_at < ((p_to + 1)::timestamp at time zone 'Asia/Manila')
    ),
    items as (
      select i.sale_id, i.product_id, i.quantity, i.line_total
        from public.sale_items i
        join sel s on s.id = i.sale_id
    ),
    sale_units as (
      select sale_id, sum(quantity) as units from items group by sale_id
    ),
    keyed as (
      select s.*, coalesce(u.units, 0) as units,
             case v_grain
               when 'day' then s.sold_on
               when 'week' then date_trunc('week', s.sold_on)::date
               else date_trunc('month', s.sold_on)::date
             end as period_start
        from sel s
        left join sale_units u on u.sale_id = s.id
    )
    select jsonb_build_object(
      'from', p_from::text,
      'to', p_to::text,
      'grain', v_grain,
      'totals', (
        select jsonb_build_object(
          'revenue', coalesce(sum(total), 0)::numeric(12, 2)::text,
          'sales_count', count(*),
          'units', coalesce(sum(units), 0),
          'average_sale', coalesce(round(avg(total), 2), 0)::numeric(12, 2)::text)
          from keyed),
      'periods', coalesce((
        select jsonb_agg(jsonb_build_object('period_start', x.period_start::text, 'revenue', x.revenue::text,
                                            'sales_count', x.n, 'units', x.units) order by x.period_start)
          from (select period_start, sum(total)::numeric(12, 2) as revenue, count(*) as n, sum(units) as units
                  from keyed group by period_start) x), '[]'::jsonb),
      'by_channel', (
        select jsonb_agg(jsonb_build_object('channel', x.channel, 'revenue', x.revenue::text, 'sales_count', x.n) order by x.ord)
          from (select ch.channel, ch.ord, coalesce(sum(k.total), 0)::numeric(12, 2) as revenue, count(k.id) as n
                  from (values ('walk_in', 1), ('online', 2), ('reseller', 3)) as ch(channel, ord)
                  left join keyed k on k.channel = ch.channel
                 group by ch.channel, ch.ord) x),
      'by_product', coalesce((
        select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'sku', x.sku, 'name', x.name,
                                            'units', x.units, 'revenue', x.revenue::text)
                         order by x.revenue desc, x.units desc, x.name)
          from (select i.product_id, p.sku, p.name, sum(i.quantity) as units, sum(i.line_total)::numeric(12, 2) as revenue
                  from items i join public.products p on p.id = i.product_id
                 group by i.product_id, p.sku, p.name) x), '[]'::jsonb)
    )
  );
end;
$$;

comment on function public.sales_report(date, date, text) is
  'Owner only. Sales totals for a date range by day, week or month (Reports and Trends).';

-- Callable by signed-in users only; each function checks the role itself.
revoke execute on function public.staff_dashboard_summary(integer, integer), public.sales_report(date, date, text)
  from public, anon;
grant execute on function public.staff_dashboard_summary(integer, integer), public.sales_report(date, date, text)
  to authenticated;

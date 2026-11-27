-- DRAFT: not a migration. supabase db start/test does not read this folder, and nothing here
-- has been applied to staging or run against a database (Docker is not installed on the working
-- machine, blocker B4). For review with James Earl Cugal (blocker B2) and Robin before it moves
-- to supabase/migrations.
--
-- Purpose: Owner-only aggregates for the Trends and Reports pages, so revenue is enforced in the
-- database and not only in the page (see frontend/src/features/dashboard/README.md, "Limitation").
-- Voided sales never count. Weeks start on Monday; months are calendar months; both are in
-- Philippine time (Asia/Manila), the same as dashboard_summary.

-- Weekly and monthly totals for the Trends page (api-contracts.md, report RPCs: trend_series).
-- Returns zero rows for weeks and months with no sales, so the chart has no gaps.
create or replace function public.trend_series(p_weeks integer default 52, p_months integer default 6)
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
create or replace function public.sales_summary(p_days integer default 0)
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

// Weekly and monthly totals for the Sales over time page (FR-11, Owner only).
// Sample mode works the totals out from the sample sales. Database mode reads trend_series, which
// counts every completed sale (no row limit) and lists every week and month, even empty ones.
import { supabase } from '../../lib/supabase.js'
import { salesApi } from '../sales/salesApi.js'
import { AVERAGE_WEEKS, MONTHS_SHOWN, monthlyTotals, weeklyTotals, withUsualWeek } from './trendsUtils.js'

const fail = (error) => {
  throw new Error(error.hint || error.message)
}

// "2026-11-30" becomes local midnight on that day, the same way the sample dates are read.
const localDay = (text) => {
  const [year, month, day] = text.split('-').map(Number)
  return new Date(year, month - 1, day)
}

// Maps the trend_series result to the shape the page uses. The function is asked for AVERAGE_WEEKS - 1
// extra weeks, which withUsualWeek uses for the averages and then drops.
export function fromTrendSeries(data) {
  const weekly = data.weekly.map((week) => ({
    start: localDay(week.week_start),
    key: week.week_start,
    revenue: Number(week.revenue),
    salesCount: week.sales_count,
    units: week.units,
  }))
  const monthly = data.monthly.map((month) => ({
    start: localDay(month.month_start),
    key: month.month_start,
    revenue: Number(month.revenue),
    salesCount: month.sales_count,
    units: month.units,
  }))
  return { weekly: withUsualWeek(weekly), monthly }
}

export const trendsApi = {
  isSample: salesApi.isSample,
  // `weeks` is how many weeks to show. Returns { weekly, monthly }, oldest first.
  async getTotals({ weeks, now = new Date() }) {
    if (salesApi.isSample) {
      const sales = await salesApi.listSales()
      return { weekly: weeklyTotals(sales, weeks, now), monthly: monthlyTotals(sales, MONTHS_SHOWN, now) }
    }
    const { data, error } = await supabase.rpc('trend_series', {
      p_weeks: weeks + AVERAGE_WEEKS - 1,
      p_months: MONTHS_SHOWN,
    })
    if (error) fail(error)
    return fromTrendSeries(data)
  },
}

import { describe, expect, it } from 'vitest'
import { fromTrendSeries } from './trendsApi.js'

// Shaped like the trend_series result: 4 extra weeks before the 2 shown, then 2 months.
const DATA = {
  weekly: [
    { week_start: '2026-10-05', sales_count: 1, units: 1, revenue: '100.00' },
    { week_start: '2026-10-12', sales_count: 2, units: 2, revenue: '200.00' },
    { week_start: '2026-10-19', sales_count: 3, units: 3, revenue: '300.00' },
    { week_start: '2026-10-26', sales_count: 4, units: 4, revenue: '400.00' },
    { week_start: '2026-11-02', sales_count: 5, units: 5, revenue: '500.00' },
    { week_start: '2026-11-09', sales_count: 6, units: 6, revenue: '600.00' },
  ],
  monthly: [
    { month_start: '2026-10-01', sales_count: 10, units: 12, revenue: '1234.50' },
    { month_start: '2026-11-01', sales_count: 0, units: 0, revenue: '0.00' },
  ],
}

describe('fromTrendSeries', () => {
  it('shows only the weeks asked for, each with the average of itself and the 3 weeks before', () => {
    const { weekly } = fromTrendSeries(DATA)
    expect(weekly.map((w) => w.key)).toEqual(['2026-10-26', '2026-11-02', '2026-11-09'])
    // (100 + 200 + 300 + 400) / 4 = 250 for the week of 26 Oct.
    expect(weekly[0]).toMatchObject({ revenue: 400, salesCount: 4, units: 4, average: 250 })
    // (200 + 300 + 400 + 500) / 4 = 350 for the week of 2 Nov.
    expect(weekly[1]).toMatchObject({ revenue: 500, average: 350 })
  })

  it('turns the money text into numbers and the dates into local days', () => {
    const { monthly } = fromTrendSeries(DATA)
    expect(monthly[0]).toMatchObject({ revenue: 1234.5, salesCount: 10, units: 12 })
    expect(monthly[0].start).toEqual(new Date(2026, 9, 1))
    expect(monthly[1].revenue).toBe(0)
  })
})

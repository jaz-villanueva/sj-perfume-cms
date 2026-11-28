import { beforeEach, describe, expect, it, vi } from 'vitest'

// Database mode with a fake Supabase client: checks which summary each role reads (B2).
const rpc = vi.fn()
const lowStock = { data: [], error: null }
vi.mock('../../lib/supabase.js', () => ({
  supabase: {
    rpc: (...args) => rpc(...args),
    from: () => ({ select: () => ({ order: async () => lowStock }) }),
  },
}))
vi.mock('../sales/salesApi.js', () => ({ salesApi: { listSales: async () => [] } }))

const { dashboardApi } = await import('./dashboardApi.js')

const NOW = new Date(2026, 9, 24, 15)
const OWNER_ROW = {
  summary: { revenue: '850.00', sales_count: 1, units: 1, average_sale: '850.00' },
  by_channel: [{ channel: 'walk_in', revenue: '850.00', sales_count: 1 }],
  daily: [],
  top_products: [],
  top_buyers: [],
}
const STAFF_ROW = {
  summary: { sales_count: 1, units: 1 },
  by_channel: [{ channel: 'walk_in', sales_count: 1 }],
  daily: [],
  top_products: [],
  top_buyers: [],
}

describe('dashboardApi in database mode (B2)', () => {
  beforeEach(() => rpc.mockReset())

  it('gives the Owner the revenue summary', async () => {
    rpc.mockResolvedValueOnce({ data: OWNER_ROW, error: null })
    const data = await dashboardApi.getDashboard({ days: 7, now: NOW })
    expect(dashboardApi.isSample).toBe(false)
    expect(rpc).toHaveBeenCalledWith('dashboard_summary', { p_days: 7, p_chart_days: 7 })
    expect(data.summary.revenue).toBe(850)
  })

  it('falls back to the Staff summary when the database says Owner only', async () => {
    rpc
      .mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'owner only', hint: 'Only the Owner can see sales totals.' } })
      .mockResolvedValueOnce({ data: STAFF_ROW, error: null })
    const data = await dashboardApi.getDashboard({ days: 7, now: NOW })
    expect(rpc).toHaveBeenLastCalledWith('staff_dashboard_summary', { p_days: 7, p_chart_days: 7 })
    expect(data.summary).toEqual({ revenue: null, salesCount: 1, units: 1, averageSale: null })
  })

  it('reads the Staff summary straight away when the role is Staff', async () => {
    rpc.mockResolvedValueOnce({ data: STAFF_ROW, error: null })
    await dashboardApi.getDashboard({ days: 7, now: NOW, role: 'staff' })
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('staff_dashboard_summary', { p_days: 7, p_chart_days: 7 })
  })

  it('reports other database errors as they are', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: '57014', message: 'timeout' } })
    await expect(dashboardApi.getDashboard({ days: 7, now: NOW })).rejects.toThrow('timeout')
    expect(rpc).toHaveBeenCalledTimes(1)
  })
})

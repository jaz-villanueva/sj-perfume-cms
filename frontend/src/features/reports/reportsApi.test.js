import { describe, expect, it } from 'vitest'
import { fromSalesSummary } from './reportsApi.js'

// Shaped like the sales_summary result. Walk-in has no sales, so the function leaves it out.
const SUMMARY = {
  totals: { sales_count: 3, units: 18, revenue: '9150.00' },
  by_channel: [
    { channel: 'online', sales_count: 2, revenue: '8300.00' },
    { channel: 'reseller', sales_count: 1, revenue: '850.00' },
  ],
  by_product: [
    { product_id: 4, sku: 'SJ-000104', name: 'Citrus Bloom Body Mist', units: 12, revenue: '3500.00' },
    { product_id: 1, sku: 'SJ-000101', name: 'Rose Velvet Eau de Parfum', units: 6, revenue: '5650.00' },
  ],
}

describe('fromSalesSummary', () => {
  it('lists every channel, with zero for one that had no sales', () => {
    const { channels } = fromSalesSummary(SUMMARY)
    expect(channels.rows).toEqual([
      { channel: 'walk_in', label: 'Walk-in', salesCount: 0, revenue: 0 },
      { channel: 'online', label: 'Online (Messenger)', salesCount: 2, revenue: 8300 },
      { channel: 'reseller', label: 'Reseller', salesCount: 1, revenue: 850 },
    ])
    expect(channels.total).toEqual({ salesCount: 3, revenue: 9150 })
  })

  it('sorts products by money in and turns the money text into numbers', () => {
    const { products } = fromSalesSummary(SUMMARY)
    expect(products.rows.map((p) => [p.name, p.units, p.revenue])).toEqual([
      ['Rose Velvet Eau de Parfum', 6, 5650],
      ['Citrus Bloom Body Mist', 12, 3500],
    ])
    expect(products.total).toEqual({ units: 18, revenue: 9150 })
  })
})

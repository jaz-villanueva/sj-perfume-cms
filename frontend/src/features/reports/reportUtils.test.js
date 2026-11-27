import { describe, expect, it } from 'vitest'
import {
  WALK_IN_NAME,
  buyerActivity,
  buyersCsv,
  csvCell,
  csvFileName,
  isSalesListTruncated,
  periodStart,
  productPerformance,
  productsCsv,
  salesByChannel,
  salesCsv,
  salesInPeriod,
  stockCsv,
  stockStatus,
  stockStatusReport,
  toCsv,
} from './reportUtils.js'

// Synthetic records only. Local dates, so the tests don't depend on the machine's time zone.
const NOW = new Date(2026, 9, 24, 15) // Saturday 24 Oct 2026, 3 PM
const at = (month, day, hour = 10, minute = 0) => new Date(2026, month - 1, day, hour, minute).toISOString()

const item = (productId, quantity, lineTotal) => ({
  productId,
  sku: `SKU-${productId}`,
  name: `Product ${productId}`,
  quantity,
  unitPrice: lineTotal / quantity,
  lineTotal,
})
const sale = (id, soldAt, fields) => ({ id, soldAt, status: 'completed', ...fields })

// Expected values below are worked out by hand from these fixtures.
const SALES = [
  sale(1, at(10, 24, 9), { channel: 'walk_in', customerId: 1, customerName: 'Synthetic Customer A', total: 850, items: [item(1, 1, 850)] }),
  sale(2, at(10, 18, 0), { channel: 'online', customerId: 2, customerName: 'Synthetic Customer B', total: 1700.1, items: [item(2, 2, 1700.1)] }),
  sale(3, at(10, 20, 12), { channel: 'reseller', resellerId: 1, resellerName: 'Synthetic Reseller', total: 6200, items: [item(1, 5, 3400), item(4, 10, 2800)] }),
  sale(4, at(10, 17, 23, 59), { channel: 'walk_in', customerId: null, total: 0.3, items: [item(3, 1, 0.1), item(3, 2, 0.2)] }),
  sale(5, at(10, 23), { channel: 'walk_in', customerId: 1, customerName: 'Synthetic Customer A', total: 999, items: [item(1, 1, 999)], status: 'voided' }),
  sale(6, at(9, 25, 8), { channel: 'online', customerId: 2, customerName: 'Synthetic Customer B', total: 500, items: [item(4, 2, 500)] }),
  sale(7, at(8, 1), { channel: 'online', customerId: 3, customerName: 'Synthetic Customer C', total: 300, items: [item(2, 1, 300)] }),
  sale(8, at(10, 30), { channel: 'online', customerId: 2, customerName: 'Synthetic Customer B', total: 100, items: [item(1, 1, 100)] }),
]

describe('periodStart and salesInPeriod', () => {
  it('starts at midnight, so the last 7 days are today and the six days before', () => {
    expect(periodStart(7, NOW)).toEqual(new Date(2026, 9, 18))
    expect(periodStart(0, NOW)).toBeNull()
  })

  it('includes a sale at midnight on the first day and leaves out the minute before it', () => {
    const ids = salesInPeriod(SALES, 7, NOW).map((s) => s.id)
    expect(ids).toEqual([1, 2, 3, 5])
    expect(ids).toContain(2) // 00:00 on 18 Oct
    expect(ids).not.toContain(4) // 23:59 on 17 Oct
  })

  it('includes a sale made at exactly the time of the report', () => {
    const atNow = [sale(9, NOW.toISOString(), { channel: 'walk_in', total: 1, items: [] })]
    expect(salesInPeriod(atNow, 7, NOW)).toHaveLength(1)
  })

  it('covers 30 and 90 days from the same rule', () => {
    expect(salesInPeriod(SALES, 30, NOW).map((s) => s.id)).toEqual([1, 2, 3, 4, 5, 6]) // from 25 Sep
    expect(salesInPeriod(SALES, 90, NOW).map((s) => s.id)).toEqual([1, 2, 3, 4, 5, 6, 7]) // from 27 Jul
  })

  it('keeps every sale for all time, including one dated after the report, and leaves that one out of a period', () => {
    expect(salesInPeriod(SALES, 0, NOW)).toHaveLength(8)
    expect(salesInPeriod(SALES, 7, NOW).map((s) => s.id)).not.toContain(8)
  })
})

describe('salesByChannel', () => {
  it('leaves voided sales out of the counts, units and revenue', () => {
    const { rows, total } = salesByChannel(salesInPeriod(SALES, 7, NOW))
    expect(rows.map((r) => [r.channel, r.salesCount, r.units, r.revenue])).toEqual([
      ['walk_in', 1, 1, 850],
      ['online', 1, 2, 1700.1],
      ['reseller', 1, 15, 6200],
    ])
    expect(total).toEqual({ salesCount: 3, units: 18, revenue: 8750.1 }) // 999 from the voided sale is not in here
  })

  it('totals the whole records, with exact centavos', () => {
    const { rows, total } = salesByChannel(SALES)
    expect(rows.map((r) => r.revenue)).toEqual([850.3, 2600.1, 6200])
    expect(total).toEqual({ salesCount: 7, units: 25, revenue: 9650.4 })
  })

  it('lists every channel, even when it has no sales', () => {
    const { rows, total } = salesByChannel([])
    expect(rows.map((r) => r.label)).toEqual(['Walk-in', 'Online (Messenger)', 'Reseller'])
    expect(total).toEqual({ salesCount: 0, units: 0, revenue: 0 })
  })

  it('keeps a sale from an unknown channel, so the total still matches the records', () => {
    const { rows, total } = salesByChannel([...SALES, sale(10, at(10, 22), { channel: 'pop_up', total: 75, items: [item(1, 1, 75)] })])
    expect(rows.at(-1)).toMatchObject({ channel: 'pop_up', salesCount: 1, revenue: 75 })
    expect(total.revenue).toBe(9725.4)
  })
})

describe('productPerformance', () => {
  it('sums units and revenue per product across sales, without voided sales', () => {
    const { rows } = productPerformance(SALES)
    expect(rows.map((r) => [r.productId, r.units, r.revenue])).toEqual([
      [1, 7, 4350], // 850 + 3,400 + 100 (the 999 voided sale is left out)
      [4, 12, 3300], // 2,800 + 500
      [2, 3, 2000.1], // 1,700.10 + 300
      [3, 3, 0.3],
    ])
  })

  it('adds up to the same units and revenue as the sales summary', () => {
    const { total } = productPerformance(SALES)
    const channels = salesByChannel(SALES).total
    expect(total.units).toBe(channels.units)
    expect(total.revenue).toBe(channels.revenue)
  })
})

describe('buyerActivity', () => {
  it('sums sales and revenue per customer and per reseller, and keeps walk-in sales as one row', () => {
    const { rows, total } = buyerActivity(SALES)
    expect(rows.map((r) => [r.name, r.type, r.salesCount, r.revenue])).toEqual([
      ['Synthetic Reseller', 'Reseller', 1, 6200],
      ['Synthetic Customer B', 'Customer', 3, 2300.1], // 1,700.10 + 500 + 100
      ['Synthetic Customer A', 'Customer', 1, 850], // the voided 999 sale is left out
      ['Synthetic Customer C', 'Customer', 1, 300],
      [WALK_IN_NAME, 'Walk-in', 1, 0.3],
    ])
    expect(total).toEqual({ salesCount: 7, revenue: 9650.4 })
  })

  it('shows a sale with no buyer name as unknown', () => {
    const { rows } = buyerActivity([sale(11, at(10, 22), { channel: 'online', customerId: 9, customerName: null, total: 40, items: [] })])
    expect(rows[0]).toMatchObject({ name: 'Unknown customer', salesCount: 1, revenue: 40 })
  })
})

describe('stockStatus', () => {
  it('is out when nothing is on hand, low at or below the reorder level, and normal above it', () => {
    expect(stockStatus(0, 0)).toBe('out')
    expect(stockStatus(0, 5)).toBe('out')
    expect(stockStatus(5, 5)).toBe('low')
    expect(stockStatus(1, 5)).toBe('low')
    expect(stockStatus(6, 5)).toBe('normal')
    expect(stockStatus(1, 0)).toBe('normal')
  })

  it('sorts out, then low, then normal, and counts each', () => {
    const items = [
      { productId: 1, sku: 'SKU-1', name: 'Product 1', brand: 'Brand A', onHand: 0, reorderLevel: 5 },
      { productId: 2, sku: 'SKU-2', name: 'Product 2', brand: 'Brand A', onHand: 5, reorderLevel: 5 },
      { productId: 3, sku: 'SKU-3', name: 'Product 3', brand: 'Brand A', onHand: 6, reorderLevel: 5 },
      { productId: 4, sku: 'SKU-4', name: 'Product 4', brand: 'Brand A', onHand: 0, reorderLevel: 0 },
      { productId: 5, sku: 'SKU-5', name: 'Product 5', brand: 'Brand A', onHand: 1, reorderLevel: 0 },
    ]
    const report = stockStatusReport(items)
    expect(report.rows.map((r) => [r.name, r.statusLabel])).toEqual([
      ['Product 1', 'Out of stock'],
      ['Product 4', 'Out of stock'],
      ['Product 2', 'Low stock'],
      ['Product 3', 'Normal'],
      ['Product 5', 'Normal'],
    ])
    expect(report.counts).toEqual({ out: 2, low: 1, normal: 2 })
    expect(report.totalOnHand).toBe(12)
  })
})

describe('CSV output', () => {
  it('quotes a cell that holds a comma, a quote or a line break, and doubles the quotes', () => {
    expect(csvCell('plain')).toBe('plain')
    expect(csvCell('Doe, Jane')).toBe('"Doe, Jane"')
    expect(csvCell('Say "hi"')).toBe('"Say ""hi"""')
    expect(csvCell('line 1\nline 2')).toBe('"line 1\nline 2"')
  })

  it('writes empty cells for missing values and leaves numbers alone', () => {
    expect(csvCell(null)).toBe('')
    expect(csvCell(undefined)).toBe('')
    expect(csvCell(12)).toBe('12')
    expect(csvCell(-3)).toBe('-3')
  })

  it('stops text that a spreadsheet would run as a formula', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"')
    expect(csvCell('+15550100')).toBe("'+15550100")
    expect(csvCell('-3 units')).toBe("'-3 units")
    expect(csvCell('@SJ')).toBe("'@SJ")
  })

  it('uses a header row and CRLF line endings', () => {
    expect(toCsv(['A', 'B'], [['x', 1]])).toBe('A,B\r\nx,1\r\n')
  })

  it('writes the channel report with money to two decimals and a total row', () => {
    expect(salesCsv(salesByChannel(SALES))).toBe(
      'Channel,Sales,Units,Revenue (PHP)\r\n' +
        'Walk-in,2,4,850.30\r\n' +
        'Online (Messenger),4,6,2600.10\r\n' +
        'Reseller,1,15,6200.00\r\n' +
        'Total,7,25,9650.40\r\n',
    )
  })

  it('writes the product and buyer reports with totals', () => {
    expect(productsCsv(productPerformance(SALES))).toBe(
      'Product,SKU,Units,Revenue (PHP)\r\n' +
        'Product 1,SKU-1,7,4350.00\r\n' +
        'Product 4,SKU-4,12,3300.00\r\n' +
        'Product 2,SKU-2,3,2000.10\r\n' +
        'Product 3,SKU-3,3,0.30\r\n' +
        'Total,,25,9650.40\r\n',
    )
    expect(buyersCsv(buyerActivity(SALES)).split('\r\n').at(-2)).toBe('Total,,7,9650.40')
  })

  it('escapes a buyer name that holds a comma and quotes', () => {
    const odd = [sale(12, at(10, 21), { channel: 'walk_in', customerId: 5, customerName: 'Synthetic, Jr. "Pat"', total: 10, items: [] })]
    expect(buyersCsv(buyerActivity(odd))).toContain('"Synthetic, Jr. ""Pat""",Customer,1,10.00')
  })

  it('writes the stock report with on-hand totals and no money columns', () => {
    const items = [
      { productId: 2, sku: 'SKU-2', name: 'Product 2', brand: 'Brand A', onHand: 5, reorderLevel: 5 },
      { productId: 1, sku: 'SKU-1', name: 'Product 1', brand: 'Brand A', onHand: 0, reorderLevel: 5 },
    ]
    expect(stockCsv(stockStatusReport(items))).toBe(
      'Product,SKU,Brand,On hand,Reorder level,Status\r\n' +
        'Product 1,SKU-1,Brand A,0,5,Out of stock\r\n' +
        'Product 2,SKU-2,Brand A,5,5,Low stock\r\n' +
        'Total,,,5,,\r\n',
    )
  })

  it('names files with the report, the period and the date', () => {
    expect(csvFileName('sales-by-channel', 30, NOW)).toBe('sales-by-channel-last-30-days-2026-10-24.csv')
    expect(csvFileName('sales-by-channel', 0, NOW)).toBe('sales-by-channel-all-time-2026-10-24.csv')
    expect(csvFileName('stock-status', null, NOW)).toBe('stock-status-2026-10-24.csv')
  })
})

describe('isSalesListTruncated', () => {
  it('warns only in database mode, once the 200-sale limit is reached', () => {
    expect(isSalesListTruncated(200, false)).toBe(true)
    expect(isSalesListTruncated(199, false)).toBe(false)
    expect(isSalesListTruncated(200, true)).toBe(false)
  })
})

// Reports (FR-11). Every figure is calculated here from the sale and stock records that the read APIs
// return, in centavos so sums stay exact. The functions are pure: the data and the time go in, rows come out.
// Each report's total is the sum of the rows above it, so a table and its CSV always add up.
import { CHANNELS, channelLabel, fromCentavos, toCentavos } from '../sales/saleUtils.js'
import { SALES_LIST_LIMIT } from '../trends/trendsUtils.js'

// The same periods as the dashboard.
export const REPORT_PERIODS = [
  { value: 7, label: 'Last 7 days' },
  { value: 30, label: 'Last 30 days' },
  { value: 90, label: 'Last 90 days' },
  { value: 0, label: 'All time' },
]

const pad = (n) => String(n).padStart(2, '0')
const localDate = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

// Midnight at the start of the period: `days - 1` days before today, so "last 7 days" includes today.
// Returns null for all time.
export function periodStart(days, now = new Date()) {
  if (!days) return null
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1))
}

// Sales from the start of the period up to now. Same rule as the dashboard. All time keeps every sale.
export function salesInPeriod(sales, days, now = new Date()) {
  const start = periodStart(days, now)
  if (!start) return sales
  return sales.filter((sale) => {
    const soldAt = new Date(sale.soldAt).getTime()
    return soldAt >= start.getTime() && soldAt <= now.getTime()
  })
}

// Voided sales stay in the records but never count toward a report.
export const countedSales = (sales) => sales.filter((sale) => sale.status !== 'voided')

const unitsIn = (items) => items.reduce((sum, item) => sum + item.quantity, 0)
// Adds money amounts in centavos, so the result has no floating-point drift.
const sumMoney = (amounts) => fromCentavos(amounts.reduce((sum, amount) => sum + toCentavos(amount), 0))

// Sales, units and revenue per channel. Every channel is listed, even with no sales.
export function salesByChannel(sales) {
  const counted = countedSales(sales)
  const channels = [...new Set([...CHANNELS.map((c) => c.value), ...counted.map((sale) => sale.channel)])]
  const rows = channels.map((channel) => {
    const inChannel = counted.filter((sale) => sale.channel === channel)
    return {
      channel,
      label: channelLabel(channel),
      salesCount: inChannel.length,
      units: inChannel.reduce((sum, sale) => sum + unitsIn(sale.items), 0),
      revenue: sumMoney(inChannel.map((sale) => sale.total)),
    }
  })
  return {
    rows,
    total: {
      salesCount: rows.reduce((sum, row) => sum + row.salesCount, 0),
      units: rows.reduce((sum, row) => sum + row.units, 0),
      revenue: sumMoney(rows.map((row) => row.revenue)),
    },
  }
}

// Units and revenue per product, biggest revenue first. Revenue is the sum of the sale line totals.
export function productPerformance(sales) {
  const products = new Map()
  for (const sale of countedSales(sales)) {
    for (const item of sale.items) {
      const row = products.get(item.productId) ?? {
        productId: item.productId,
        sku: item.sku ?? '',
        name: item.name ?? '',
        units: 0,
        lineCentavos: 0,
      }
      row.units += item.quantity
      row.lineCentavos += toCentavos(item.lineTotal)
      products.set(item.productId, row)
    }
  }
  const rows = [...products.values()]
    .sort((a, b) => b.lineCentavos - a.lineCentavos || b.units - a.units || a.name.localeCompare(b.name))
    .map(({ lineCentavos, ...row }) => ({ ...row, revenue: fromCentavos(lineCentavos) }))
  return {
    rows,
    total: {
      units: rows.reduce((sum, row) => sum + row.units, 0),
      revenue: sumMoney(rows.map((row) => row.revenue)),
    },
  }
}

export const WALK_IN_NAME = 'Walk-in (no customer recorded)'
const BUYER_TYPES = { customer: 'Customer', reseller: 'Reseller', walk_in: 'Walk-in' }

function buyerOf(sale) {
  if (sale.resellerId) {
    return { key: `reseller:${sale.resellerId}`, type: 'reseller', name: sale.resellerName || 'Unknown reseller' }
  }
  if (sale.customerId) {
    return { key: `customer:${sale.customerId}`, type: 'customer', name: sale.customerName || 'Unknown customer' }
  }
  return { key: 'walk_in', type: 'walk_in', name: WALK_IN_NAME }
}

// Sales count and revenue per buyer (customer or reseller), biggest revenue first. Walk-in sales with no
// customer are kept as one row, so the rows add up to the period's total.
export function buyerActivity(sales) {
  const buyers = new Map()
  for (const sale of countedSales(sales)) {
    const buyer = buyerOf(sale)
    const row = buyers.get(buyer.key) ?? {
      key: buyer.key,
      type: BUYER_TYPES[buyer.type],
      name: buyer.name,
      salesCount: 0,
      revenueCentavos: 0,
    }
    row.salesCount += 1
    row.revenueCentavos += toCentavos(sale.total)
    buyers.set(buyer.key, row)
  }
  const rows = [...buyers.values()]
    .sort((a, b) => b.revenueCentavos - a.revenueCentavos || b.salesCount - a.salesCount || a.name.localeCompare(b.name))
    .map(({ revenueCentavos, ...row }) => ({ ...row, revenue: fromCentavos(revenueCentavos) }))
  return {
    rows,
    total: {
      salesCount: rows.reduce((sum, row) => sum + row.salesCount, 0),
      revenue: sumMoney(rows.map((row) => row.revenue)),
    },
  }
}

export const STOCK_LABELS = { out: 'Out of stock', low: 'Low stock', normal: 'Normal' }
const STOCK_ORDER = ['out', 'low', 'normal']

// The same rule as the Products screen and the dashboard: out when none are on hand, low when at or
// below the reorder level, normal otherwise.
export function stockStatus(onHand, reorderLevel) {
  if (onHand <= 0) return 'out'
  if (onHand <= reorderLevel) return 'low'
  return 'normal'
}

// Stock on hand per product: out first, then low, then normal, each group by name. Shows no money, so
// Staff can see it.
export function stockStatusReport(items) {
  const rows = items
    .map((item) => {
      const status = stockStatus(item.onHand, item.reorderLevel)
      return {
        productId: item.productId,
        sku: item.sku ?? '',
        name: item.name ?? '',
        brand: item.brand ?? '',
        onHand: item.onHand,
        reorderLevel: item.reorderLevel,
        status,
        statusLabel: STOCK_LABELS[status],
      }
    })
    .sort((a, b) => STOCK_ORDER.indexOf(a.status) - STOCK_ORDER.indexOf(b.status) || a.name.localeCompare(b.name))
  const counts = { out: 0, low: 0, normal: 0 }
  for (const row of rows) counts[row.status] += 1
  return { rows, counts, totalOnHand: rows.reduce((sum, row) => sum + row.onHand, 0) }
}

// Text that a spreadsheet could run as a formula (starting with = + - @, a tab or a carriage return)
// gets a leading apostrophe. Names come from users, so this applies to every text cell.
const FORMULA_START = /^[=+\-@\t\r]/

// One CSV cell (RFC 4180): quoted when it holds a comma, a quote or a line break, with quotes doubled.
export function csvCell(value) {
  if (value === null || value === undefined) return ''
  let text = String(value)
  if (typeof value === 'string' && FORMULA_START.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

// Header row, then one line per row, with CRLF line endings.
export function toCsv(headings, rows) {
  return [headings, ...rows].map((cells) => cells.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

const money = (amount) => amount.toFixed(2)

export function salesCsv({ rows, total }) {
  return toCsv(
    ['Channel', 'Sales', 'Units', 'Revenue (PHP)'],
    [
      ...rows.map((row) => [row.label, row.salesCount, row.units, money(row.revenue)]),
      ['Total', total.salesCount, total.units, money(total.revenue)],
    ],
  )
}

export function productsCsv({ rows, total }) {
  return toCsv(
    ['Product', 'SKU', 'Units', 'Revenue (PHP)'],
    [
      ...rows.map((row) => [row.name, row.sku, row.units, money(row.revenue)]),
      ['Total', '', total.units, money(total.revenue)],
    ],
  )
}

export function buyersCsv({ rows, total }) {
  return toCsv(
    ['Buyer', 'Type', 'Sales', 'Revenue (PHP)'],
    [
      ...rows.map((row) => [row.name, row.type, row.salesCount, money(row.revenue)]),
      ['Total', '', total.salesCount, money(total.revenue)],
    ],
  )
}

export function stockCsv({ rows, totalOnHand }) {
  return toCsv(
    ['Product', 'SKU', 'Brand', 'On hand', 'Reorder level', 'Status'],
    [
      ...rows.map((row) => [row.name, row.sku, row.brand, row.onHand, row.reorderLevel, row.statusLabel]),
      ['Total', '', '', totalOnHand, '', ''],
    ],
  )
}

// e.g. sales-by-channel-last-30-days-2026-10-24.csv. Reports without a period pass null.
export function csvFileName(name, days = null, now = new Date()) {
  const period = days === null ? '' : `-${days ? `last-${days}-days` : 'all-time'}`
  return `${name}${period}-${localDate(now)}.csv`
}

// Database mode reads at most SALES_LIST_LIMIT sales, so the sales reports can be short once it is reached.
export const isSalesListTruncated = (salesCount, isSample) => !isSample && salesCount >= SALES_LIST_LIMIT

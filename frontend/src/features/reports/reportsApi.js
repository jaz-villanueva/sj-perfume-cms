// Data for the sales reports on the Reports page (FR-11, Owner only).
// Sample mode works every figure out from the sample sales. Database mode reads sales_summary for the
// totals, the channels and the products, so every completed sale is counted. Best customers still come
// from the sales list, which holds only the latest sales (see isSalesListTruncated).
import { supabase } from '../../lib/supabase.js'
import { CHANNELS, channelLabel } from '../sales/saleUtils.js'
import { salesApi } from '../sales/salesApi.js'
import {
  buyerActivity,
  isSalesListTruncated,
  productPerformance,
  salesByChannel,
  salesInPeriod,
} from './reportUtils.js'

const fail = (error) => {
  throw new Error(error.hint || error.message)
}

// Maps the sales_summary result to the shapes the report tables use.
export function fromSalesSummary(data) {
  const byChannel = new Map(data.by_channel.map((row) => [row.channel, row]))
  // Every channel is listed, even one with no sales, as the sample report does.
  const channelRows = CHANNELS.map(({ value }) => {
    const found = byChannel.get(value)
    return {
      channel: value,
      label: channelLabel(value),
      salesCount: found ? found.sales_count : 0,
      revenue: found ? Number(found.revenue) : 0,
    }
  })
  const productRows = data.by_product
    .map((row) => ({
      productId: row.product_id,
      sku: row.sku ?? '',
      name: row.name ?? '',
      units: row.units,
      revenue: Number(row.revenue),
    }))
    .sort((a, b) => b.revenue - a.revenue || b.units - a.units || a.name.localeCompare(b.name))
  return {
    channels: {
      rows: channelRows,
      total: { salesCount: data.totals.sales_count, revenue: Number(data.totals.revenue) },
    },
    products: {
      rows: productRows,
      total: { units: data.totals.units, revenue: Number(data.totals.revenue) },
    },
  }
}

export const reportsApi = {
  isSample: salesApi.isSample,
  // The sales reports for the last `days` days (0 = all time).
  // Returns { channels, products, buyers, truncated, now }.
  async getSalesReport({ days, now = new Date() }) {
    const sales = await salesApi.listSales()
    const inPeriod = salesInPeriod(sales, days, now)
    const buyers = buyerActivity(inPeriod)
    if (salesApi.isSample) {
      return {
        channels: salesByChannel(inPeriod),
        products: productPerformance(inPeriod),
        buyers,
        truncated: false,
        now,
      }
    }
    const { data, error } = await supabase.rpc('sales_summary', { p_days: days })
    if (error) fail(error)
    return {
      ...fromSalesSummary(data),
      buyers,
      truncated: isSalesListTruncated(sales.length, salesApi.isSample),
      now,
    }
  },
}

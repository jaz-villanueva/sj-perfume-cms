import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../app/auth.js'
import { inventoryApi } from '../inventory/inventoryApi.js'
import { formatPeso } from '../sales/saleUtils.js'
import { salesApi } from '../sales/salesApi.js'
import { SALES_LIST_LIMIT } from '../trends/trendsUtils.js'
import {
  REPORT_PERIODS,
  buyerActivity,
  buyersCsv,
  csvFileName,
  isSalesListTruncated,
  periodStart,
  productPerformance,
  productsCsv,
  salesByChannel,
  salesCsv,
  salesInPeriod,
  stockCsv,
  stockStatusReport,
} from './reportUtils.js'
import styles from './reports.module.css'

const count = new Intl.NumberFormat('en-PH')
const longDate = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })
// The sample sales have fixed dates in October 2026, so sample mode opens on All time; real data opens on 30 days.
const DEFAULT_PERIOD = salesApi.isSample ? 0 : 30
const STATUS_CLASS = { out: styles.statusOut, low: styles.statusLow, normal: styles.statusNormal }

const describePeriod = (days, now) =>
  days ? `${longDate.format(periodStart(days, now))} to ${longDate.format(now)}` : 'All recorded sales'

// Saves a report as a CSV file. The byte-order mark lets Excel read names with non-English letters correctly.
function downloadCsv(fileName, text) {
  const blob = new Blob(['\uFEFF', text], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

// Sales reports (sales, products, buyers) are for the Owner only (FR-11). Stock status has no money,
// so Staff see it. The check here only decides what the screen shows; the read itself is not made for Staff.
export default function ReportsPage() {
  const { role } = useAuth()
  const isOwner = role === 'owner'
  const [period, setPeriod] = useState(DEFAULT_PERIOD)
  const [data, setData] = useState(null) // { sales, inventory, now }; sales stay null unless the Owner loads them
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    let active = true
    const sales = isOwner ? salesApi.listSales() : Promise.resolve(null)
    Promise.all([sales, inventoryApi.listInventory()])
      .then(([salesList, inventory]) => {
        if (!active) return
        // One "now" for the whole page, so every figure uses the same day.
        setData({ sales: salesList, inventory, now: new Date() })
        setLoadError('')
      })
      .catch((error) => active && setLoadError(`Could not load the reports: ${error.message}`))
    return () => {
      active = false
    }
  }, [isOwner])

  const soldInPeriod = useMemo(
    () => (isOwner && data?.sales ? salesInPeriod(data.sales, period, data.now) : null),
    [isOwner, data, period],
  )
  const channels = useMemo(() => (soldInPeriod ? salesByChannel(soldInPeriod) : null), [soldInPeriod])
  const products = useMemo(() => (soldInPeriod ? productPerformance(soldInPeriod) : null), [soldInPeriod])
  const buyers = useMemo(() => (soldInPeriod ? buyerActivity(soldInPeriod) : null), [soldInPeriod])
  const stock = useMemo(() => (data ? stockStatusReport(data.inventory) : null), [data])

  const loaded = stock !== null && (!isOwner || channels !== null)
  const truncated = loaded && isOwner && isSalesListTruncated(data.sales.length, salesApi.isSample)
  const periodText = loaded ? describePeriod(period, data.now) : ''

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.band}>Insights</p>
          <h1 className={styles.title}>Reports</h1>
          <p className={styles.lead}>
            {isOwner
              ? 'What sold, who bought, and what is running low.'
              : 'How much stock we have for each product.'}
          </p>
        </div>
        {isOwner && (
          <label className={styles.period}>
            <span className={styles.eyebrow}>Show</span>
            <select value={period} onChange={(e) => setPeriod(Number(e.target.value))}>
              {REPORT_PERIODS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
        )}
      </header>

      {salesApi.isSample && <p className={styles.note}>Sample data. Not real sales.</p>}
      {truncated && (
        <p className={styles.note}>
          Showing the latest {SALES_LIST_LIMIT} sales. Older sales are left out, so the sales reports can be short for older periods.
        </p>
      )}
      {loadError && <p role="alert" className={styles.error}>{loadError}</p>}
      {!loaded && !loadError && <p className={styles.muted}>Loading…</p>}

      {loaded && (
        <>
          {isOwner ? (
            <>
              <SalesByChannel
                report={channels}
                subtitle={`${periodText}. Cancelled sales are left out.`}
                onDownload={() => downloadCsv(csvFileName('sales-by-channel', period, data.now), salesCsv(channels))}
              />
              <ProductPerformance
                report={products}
                subtitle={`${periodText}. Money in from each product.`}
                onDownload={() => downloadCsv(csvFileName('product-performance', period, data.now), productsCsv(products))}
              />
              <BuyerActivity
                report={buyers}
                subtitle={`${periodText}. Walk-in sales are not listed by name.`}
                onDownload={() => downloadCsv(csvFileName('customer-reseller-activity', period, data.now), buyersCsv(buyers))}
              />
            </>
          ) : (
            <p className={styles.muted}>Sales and revenue reports are available to the Owner.</p>
          )}
          <StockStatus
            report={stock}
            onDownload={() => downloadCsv(csvFileName('stock-status', null, data.now), stockCsv(stock))}
          />
        </>
      )}
    </section>
  )
}

function ReportPanel({ id, title, subtitle, onDownload, children }) {
  return (
    <section className={styles.panel} aria-labelledby={id}>
      <div className={styles.panelHead}>
        <div>
          <h2 id={id}>{title}</h2>
          <p className={styles.subtitle}>{subtitle}</p>
        </div>
        <button type="button" className={styles.download} onClick={onDownload}>Download</button>
      </div>
      {children}
    </section>
  )
}

function SalesByChannel({ report, subtitle, onDownload }) {
  return (
    <ReportPanel id="sales-heading" title="Where sales came from" subtitle={subtitle} onDownload={onDownload}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">Channel</th>
            <th scope="col" className={styles.number}>Sales</th>
            <th scope="col" className={styles.number}>Bottles</th>
            <th scope="col" className={styles.number}>Money in</th>
          </tr>
        </thead>
        <tbody>
          {report.rows.map((row) => (
            <tr key={row.channel}>
              <td>{row.label}</td>
              <td className={styles.number}>{count.format(row.salesCount)}</td>
              <td className={styles.number}>{count.format(row.units)}</td>
              <td className={styles.number}>{formatPeso(row.revenue)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className={styles.totalRow}>
            <th scope="row">Total</th>
            <td className={styles.number}>{count.format(report.total.salesCount)}</td>
            <td className={styles.number}>{count.format(report.total.units)}</td>
            <td className={styles.number}>{formatPeso(report.total.revenue)}</td>
          </tr>
        </tfoot>
      </table>
    </ReportPanel>
  )
}

function ProductPerformance({ report, subtitle, onDownload }) {
  return (
    <ReportPanel id="products-heading" title="Best sellers" subtitle={subtitle} onDownload={onDownload}>
      {report.rows.length === 0 ? (
        <p className={styles.muted}>No products sold in this period.</p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Product</th>
              <th scope="col" className={styles.number}>Bottles</th>
              <th scope="col" className={styles.number}>Money in</th>
            </tr>
          </thead>
          <tbody>
            {report.rows.map((row) => (
              <tr key={row.productId}>
                <td>
                  {row.name}
                  {row.sku && <span className={styles.sku}>{row.sku}</span>}
                </td>
                <td className={styles.number}>{count.format(row.units)}</td>
                <td className={styles.number}>{formatPeso(row.revenue)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className={styles.totalRow}>
              <th scope="row">Total</th>
              <td className={styles.number}>{count.format(report.total.units)}</td>
              <td className={styles.number}>{formatPeso(report.total.revenue)}</td>
            </tr>
          </tfoot>
        </table>
      )}
    </ReportPanel>
  )
}

function BuyerActivity({ report, subtitle, onDownload }) {
  return (
    <ReportPanel id="buyers-heading" title="Best customers" subtitle={subtitle} onDownload={onDownload}>
      {report.rows.length === 0 ? (
        <p className={styles.muted}>No sales in this period.</p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Customer</th>
              <th scope="col">Type</th>
              <th scope="col" className={styles.number}>Sales</th>
              <th scope="col" className={styles.number}>Money in</th>
            </tr>
          </thead>
          <tbody>
            {report.rows.map((row) => (
              <tr key={row.key}>
                <td>{row.name}</td>
                <td>{row.type}</td>
                <td className={styles.number}>{count.format(row.salesCount)}</td>
                <td className={styles.number}>{formatPeso(row.revenue)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className={styles.totalRow}>
              <th scope="row">Total</th>
              <td />
              <td className={styles.number}>{count.format(report.total.salesCount)}</td>
              <td className={styles.number}>{formatPeso(report.total.revenue)}</td>
            </tr>
          </tfoot>
        </table>
      )}
    </ReportPanel>
  )
}

function StockStatus({ report, onDownload }) {
  return (
    <ReportPanel
      id="stock-heading"
      title="Stock levels"
      subtitle="How much of each product we have left, and what is running low."
      onDownload={onDownload}
    >
      <p className={styles.counts}>
        {report.counts.out} out of stock, {report.counts.low} low stock, {report.counts.normal} normal
      </p>
      {report.rows.length === 0 ? (
        <p className={styles.muted}>No active products yet.</p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Product</th>
              <th scope="col" className={styles.number}>In stock</th>
              <th scope="col" className={styles.number}>Restock at</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {report.rows.map((row) => (
              <tr key={row.productId}>
                <td>
                  {row.name}
                  {row.sku && <span className={styles.sku}>{row.sku}</span>}
                </td>
                <td className={styles.number}>{count.format(row.onHand)}</td>
                <td className={styles.number}>{count.format(row.reorderLevel)}</td>
                <td>
                  <span className={`${styles.status} ${STATUS_CLASS[row.status]}`}>{row.statusLabel}</span>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className={styles.totalRow}>
              <th scope="row">Total on hand</th>
              <td className={styles.number}>{count.format(report.totalOnHand)}</td>
              <td />
              <td />
            </tr>
          </tfoot>
        </table>
      )}
    </ReportPanel>
  )
}

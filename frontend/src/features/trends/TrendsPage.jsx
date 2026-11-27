import { useEffect, useMemo, useState } from 'react'
import { formatPeso } from '../sales/saleUtils.js'
import { salesApi } from '../sales/salesApi.js'
import ColumnChart from './ColumnChart.jsx'
import {
  MONTHS_SHOWN,
  SALES_LIST_LIMIT,
  WEEK_OPTIONS,
  monthlyTotals,
  productUnitsByWeek,
  productsSold,
  weeklyTotals,
} from './trendsUtils.js'
import styles from './trends.module.css'

const shortDate = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric' })
const longDate = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })
const monthShort = new Intl.DateTimeFormat('en-PH', { month: 'short' })
const monthLong = new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric' })
const bottles = (n) => `${n} ${n === 1 ? 'bottle' : 'bottles'}`

// The sample sales have fixed dates in October 2026, so sample mode shows a full year; real data opens on 12 weeks.
const DEFAULT_WEEKS = salesApi.isSample ? 52 : 12

export default function TrendsPage() {
  const [weeks, setWeeks] = useState(DEFAULT_WEEKS)
  const [data, setData] = useState(null) // { sales, now }, loaded once so every figure uses the same day
  const [loadError, setLoadError] = useState('')
  const [chosenProduct, setChosenProduct] = useState('')

  useEffect(() => {
    let active = true
    salesApi
      .listSales()
      .then((sales) => {
        if (!active) return
        setData({ sales, now: new Date() })
        setLoadError('')
      })
      .catch((error) => active && setLoadError(`Could not load sales: ${error.message}`))
    return () => {
      active = false
    }
  }, [])

  const weekly = useMemo(() => (data ? weeklyTotals(data.sales, weeks, data.now) : []), [data, weeks])
  const monthly = useMemo(() => (data ? monthlyTotals(data.sales, MONTHS_SHOWN, data.now) : []), [data])
  const products = useMemo(() => (data ? productsSold(data.sales, weeks, data.now) : []), [data, weeks])
  const product = products.find((p) => String(p.productId) === chosenProduct) ?? products[0] ?? null
  const productWeeks = useMemo(
    () => (data && product ? productUnitsByWeek(data.sales, product.productId, weeks, data.now) : []),
    [data, product, weeks],
  )
  const truncated = data && !salesApi.isSample && data.sales.length >= SALES_LIST_LIMIT

  const weekItems = weekly.map((week) => ({
    key: week.key,
    label: shortDate.format(week.start),
    caption: `Week of ${longDate.format(week.start)}`,
    value: week.revenue,
    average: week.average,
  }))
  const monthItems = monthly.map((month) => ({
    key: month.key,
    label: monthShort.format(month.start),
    caption: monthLong.format(month.start),
    value: month.revenue,
  }))
  const productItems = productWeeks.map((week) => ({
    key: week.key,
    label: shortDate.format(week.start),
    caption: `Week of ${longDate.format(week.start)}`,
    value: week.units,
  }))

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.band}>Insights</p>
          <h1 className={styles.title}>Sales over time</h1>
          <p className={styles.lead}>How much we sold each week and each month.</p>
        </div>
        <label className={styles.period}>
          <span className={styles.eyebrow}>Show</span>
          <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
            {WEEK_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
      </header>

      {salesApi.isSample && <p className={styles.sampleNote}>Sample data. Not real sales.</p>}
      {truncated && (
        <p className={styles.sampleNote}>Only the latest sales are shown, so the oldest weeks may look low.</p>
      )}
      {loadError && <p role="alert" className={styles.error}>{loadError}</p>}
      {!data && !loadError && <p className={styles.muted}>Loading…</p>}

      {data && (
        <>
          <section className={styles.panel} aria-labelledby="weekly-heading">
            <h2 id="weekly-heading">Sales each week</h2>
            <p className={styles.subtitle}>Each bar is one week. The line shows a usual week.</p>
            <ColumnChart items={weekItems} format={formatPeso} averageLabel="usual week" />
          </section>

          <section className={styles.panel} aria-labelledby="monthly-heading">
            <h2 id="monthly-heading">Sales each month</h2>
            <p className={styles.subtitle}>Each bar is one month. Cancelled sales are not counted.</p>
            <ColumnChart items={monthItems} format={formatPeso} averageLabel="usual month" />
          </section>

          <section className={styles.panel} aria-labelledby="product-heading">
            <h2 id="product-heading">One product over time</h2>
            {product ? (
              <>
                <label className={styles.field}>
                  <span className={styles.eyebrow}>Product</span>
                  <select value={String(product.productId)} onChange={(e) => setChosenProduct(e.target.value)}>
                    {products.map((p) => (
                      <option key={p.productId} value={String(p.productId)}>{p.name}</option>
                    ))}
                  </select>
                </label>
                <p className={styles.subtitle}>Bottles sold each week.</p>
                <ColumnChart items={productItems} format={bottles} averageLabel="usual week" />
              </>
            ) : (
              <p className={styles.muted}>Nothing sold in these weeks.</p>
            )}
          </section>
        </>
      )}
    </section>
  )
}

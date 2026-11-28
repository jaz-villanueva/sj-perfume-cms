import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../app/auth.js'
import { formatPeso } from '../sales/saleUtils.js'
import { salesApi } from '../sales/salesApi.js'
import ColumnChart from './ColumnChart.jsx'
import { trendsApi } from './trendsApi.js'
import { SALES_LIST_LIMIT, WEEK_OPTIONS, productUnitsByWeek, productsSold } from './trendsUtils.js'
import styles from './trends.module.css'

const shortDate = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric' })
const longDate = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })
const monthShort = new Intl.DateTimeFormat('en-PH', { month: 'short' })
const monthLong = new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric' })
const bottles = (n) => `${n} ${n === 1 ? 'bottle' : 'bottles'}`

// The sample sales have fixed dates in October 2026, so sample mode shows a full year; real data opens on 12 weeks.
const DEFAULT_WEEKS = salesApi.isSample ? 52 : 12

export default function TrendsPage() {
  // Sales totals are for the Owner only (FR-11). Anyone else sees a short note instead.
  const { role } = useAuth()
  const isOwner = role === 'owner'
  const [weeks, setWeeks] = useState(DEFAULT_WEEKS)
  const [totals, setTotals] = useState(null) // { weekly, monthly } from trendsApi
  const [sales, setSales] = useState(null) // { list, now } for the one-product chart
  const [loadError, setLoadError] = useState('')
  const [chosenProduct, setChosenProduct] = useState('')

  useEffect(() => {
    if (!isOwner) return undefined
    let active = true
    trendsApi
      .getTotals({ weeks })
      .then((result) => {
        if (!active) return
        setTotals(result)
        setLoadError('')
      })
      .catch((error) => active && setLoadError(`Could not load sales: ${error.message}`))
    return () => {
      active = false
    }
  }, [isOwner, weeks])

  useEffect(() => {
    if (!isOwner) return undefined
    let active = true
    salesApi
      .listSales()
      .then((list) => {
        if (active) setSales({ list, now: new Date() })
      })
      .catch((error) => active && setLoadError(`Could not load sales: ${error.message}`))
    return () => {
      active = false
    }
  }, [isOwner])

  const products = useMemo(() => (sales ? productsSold(sales.list, weeks, sales.now) : []), [sales, weeks])
  const product = products.find((p) => String(p.productId) === chosenProduct) ?? products[0] ?? null
  const productWeeks = useMemo(
    () => (sales && product ? productUnitsByWeek(sales.list, product.productId, weeks, sales.now) : []),
    [sales, product, weeks],
  )
  // Only the one-product chart reads the sales list, so only it has the sales limit.
  const truncated = sales !== null && !salesApi.isSample && sales.list.length >= SALES_LIST_LIMIT
  const loaded = totals !== null && sales !== null

  const weekItems = (totals?.weekly ?? []).map((week) => ({
    key: week.key,
    label: shortDate.format(week.start),
    caption: `Week of ${longDate.format(week.start)}`,
    value: week.revenue,
    average: week.average,
  }))
  const monthItems = (totals?.monthly ?? []).map((month) => ({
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
        {isOwner && (
          <label className={styles.period}>
            <span className={styles.eyebrow}>Show</span>
            <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
              {WEEK_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
        )}
      </header>

      {salesApi.isSample && <p className={styles.sampleNote}>Sample data. Not real sales.</p>}
      {!isOwner && <p className={styles.muted}>Sales over time is for the Owner.</p>}
      {truncated && (
        <p className={styles.sampleNote}>
          The one-product chart uses the latest {SALES_LIST_LIMIT} sales, so its oldest weeks may look low.
        </p>
      )}
      {loadError && <p role="alert" className={styles.error}>{loadError}</p>}
      {isOwner && !loaded && !loadError && <p className={styles.muted}>Loading…</p>}

      {isOwner && loaded && (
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

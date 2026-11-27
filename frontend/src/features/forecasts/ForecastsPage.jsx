import { useEffect, useState } from 'react'
import { forecastsApi } from './forecastsApi.js'
import styles from './forecasts.module.css'

const count = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 1 })
const weekFormat = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const stampFormat = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' })

// The method names the forecasting package writes, in plain words.
const METHOD_LABEL = {
  naive: 'Same as last week',
  ma4: '4-week average',
  ses: 'Smoothed average',
  holt: 'Trend (Holt)',
}
const BASIS_LABEL = {
  product_backtest: 'Own backtest',
  pooled_short_history: 'Pooled: short history',
  pooled_no_backtest: 'Pooled: no backtest',
}

const percent = (value) => (value === null || value === undefined ? 'n/a' : `${Math.round(value * 100)}%`)
const decimal = (value) => (value === null || value === undefined ? 'n/a' : value.toFixed(2))

export default function ForecastsPage() {
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    let active = true
    forecastsApi
      .getForecasts()
      .then((result) => {
        if (active) setData(result)
      })
      .catch((error) => active && setLoadError(`Could not load the forecasts: ${error.message}`))
    return () => {
      active = false
    }
  }, [])

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.band}>Insights</p>
          <h1 className={styles.title}>Forecasts</h1>
          <p className={styles.lead}>
            Estimates for the coming weeks and advisory reorder suggestions. Nothing here places an order; the Owner decides.
          </p>
        </div>
      </header>

      {loadError && <p role="alert" className={styles.error}>{loadError}</p>}
      {data?.notConnected && (
        <p className={styles.note}>
          Forecasts are not connected to the database yet. The nightly job that writes them is not built, and it needs client data first.
        </p>
      )}
      {!data && !loadError && <p className={styles.muted}>Loading…</p>}
      {data && !data.notConnected && <ForecastReport data={data} />}
    </section>
  )
}

function ForecastReport({ data }) {
  const names = new Map(data.products.map((product) => [product.sku, product.name]))
  const skus = Object.keys(data.forecasts).sort()
  const weekStarts = skus.length > 0 ? data.forecasts[skus[0]].weeks.map((week) => week.weekStart) : []
  const firstWeek = weekStarts[0]
  const lastWeek = weekStarts[weekStarts.length - 1]
  const lowConfidenceCount = skus.filter((sku) => data.forecasts[sku].lowConfidence).length

  return (
    <>
      {data.sample && <p className={styles.note}>Showing sample data, not client data.</p>}
      <p className={styles.info}>
        Generated {stampFormat.format(new Date(data.generatedAt))}. Forecast weeks run from{' '}
        {weekFormat.format(new Date(`${firstWeek}T00:00:00Z`))} to {weekFormat.format(new Date(`${lastWeek}T00:00:00Z`))}.
        {data.sample && ` ${data.dataNote}`} The method choice is a default, pending the client's data review (SRS section 5).
      </p>

      <ReorderPanel rows={data.reorder} names={names} leadTimeWeeks={data.leadTimeWeeks} />

      <ForecastPanel
        skus={skus}
        forecasts={data.forecasts}
        names={names}
        weekStarts={weekStarts}
        horizonWeeks={data.horizonWeeks}
        lowConfidenceCount={lowConfidenceCount}
      />

      <AccuracyPanel rows={data.backtest} names={names} />

      <LimitsPanel skus={skus} forecasts={data.forecasts} names={names} />
    </>
  )
}

function Panel({ id, title, subtitle, children }) {
  return (
    <section className={styles.panel} aria-labelledby={id}>
      <div className={styles.panelHead}>
        <div>
          <h2 id={id}>{title}</h2>
          <p className={styles.subtitle}>{subtitle}</p>
        </div>
      </div>
      {children}
    </section>
  )
}

function ReorderPanel({ rows, names, leadTimeWeeks }) {
  return (
    <Panel
      id="reorder-heading"
      title="Reorder suggestions"
      subtitle={`Advisory, from the forecast and current stock. Lead time ${leadTimeWeeks} weeks. The formula is provisional until the client confirms it.`}
    >
      <div className={styles.tableScroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Product</th>
              <th scope="col" className={styles.number}>On hand</th>
              <th scope="col" className={styles.number}>Reorder level</th>
              <th scope="col" className={styles.number}>Projected stock</th>
              <th scope="col" className={styles.number}>Suggested order</th>
              <th scope="col">Note</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.sku}>
                <td>
                  {names.get(row.sku) ?? row.sku}
                  <div className={styles.sku}>{row.sku}</div>
                </td>
                <td className={styles.number}>{count.format(row.onHandUnits)}</td>
                <td className={styles.number}>{count.format(row.reorderLevel)}</td>
                <td className={styles.number}>{count.format(row.projectedStockUnits)}</td>
                <td className={styles.number}>{row.suggestedOrderUnits > 0 ? `${count.format(row.suggestedOrderUnits)} units` : 'None'}</td>
                <td>
                  {row.lowConfidence && <span className={`${styles.status} ${styles.statusLow}`}>Low confidence</span>}
                  <div className={styles.reason}>{row.reason}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

function ForecastPanel({ skus, forecasts, names, weekStarts, horizonWeeks, lowConfidenceCount }) {
  return (
    <Panel
      id="forecast-heading"
      title={`Forecast, next ${horizonWeeks} weeks`}
      subtitle={`Estimated units per week. Each column starts on the date shown. ${lowConfidenceCount} of ${skus.length} products are flagged low confidence.`}
    >
      <div className={styles.tableScroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Product</th>
              <th scope="col">Method</th>
              {weekStarts.map((week) => (
                <th key={week} scope="col" className={styles.number}>
                  {weekFormat.format(new Date(`${week}T00:00:00Z`))}
                </th>
              ))}
              <th scope="col">Confidence</th>
            </tr>
          </thead>
          <tbody>
            {skus.map((sku) => {
              const forecast = forecasts[sku]
              return (
                <tr key={sku}>
                  <td>
                    {names.get(sku) ?? sku}
                    <div className={styles.sku}>{sku}</div>
                  </td>
                  <td>{METHOD_LABEL[forecast.method] ?? forecast.method}</td>
                  {forecast.weeks.map((week) => (
                    <td key={week.weekStart} className={styles.number}>{count.format(week.units)}</td>
                  ))}
                  <td>
                    {forecast.lowConfidence ? (
                      <span className={`${styles.status} ${styles.statusLow}`}>Low confidence</span>
                    ) : (
                      <span className={`${styles.status} ${styles.statusNormal}`}>Estimate</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

function AccuracyPanel({ rows, names }) {
  const chosen = rows.filter((row) => row.selected)
  return (
    <Panel
      id="accuracy-heading"
      title="How accurate are these?"
      subtitle="Backtest: one week ahead on the last 8 weeks of each product's history. A MASE below 1 means the method beats the same-as-last-week baseline."
    >
      <div className={styles.tableScroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Product</th>
              <th scope="col">Method used</th>
              <th scope="col">How it was chosen</th>
              <th scope="col" className={styles.number}>WAPE</th>
              <th scope="col" className={styles.number}>MASE</th>
            </tr>
          </thead>
          <tbody>
            {chosen.map((row) => (
              <tr key={row.sku}>
                <td>
                  {names.get(row.sku) ?? row.sku}
                  <div className={styles.sku}>{row.sku}</div>
                </td>
                <td>{METHOD_LABEL[row.candidate] ?? row.candidate}</td>
                <td>{BASIS_LABEL[row.selectionBasis] ?? row.selectionBasis}</td>
                <td className={styles.number}>{percent(row.wape)}</td>
                <td className={styles.number}>{decimal(row.mase)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

function LimitsPanel({ skus, forecasts, names }) {
  return (
    <Panel id="limits-heading" title="Limitations" subtitle="What the forecast can and cannot tell you, per product.">
      <ul className={styles.limits}>
        {skus.map((sku) => (
          <li key={sku}>
            <strong>{names.get(sku) ?? sku}:</strong> {forecasts[sku].limitations}
          </li>
        ))}
      </ul>
    </Panel>
  )
}

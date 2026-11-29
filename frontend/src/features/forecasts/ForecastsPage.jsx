import { useEffect, useState } from 'react'
import { forecastsApi } from './forecastsApi.js'
import styles from './forecasts.module.css'

// "Ana and Ben", "Ana, Ben and Cy"
function joinNames(list) {
  if (list.length <= 1) return list.join('')
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`
}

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
      .catch((error) => active && setLoadError(`Could not load the forecast: ${error.message}`))
    return () => {
      active = false
    }
  }, [])

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.band}>Insights</p>
          <h1 className={styles.title}>Forecast</h1>
          <p className={styles.lead}>What to restock next.</p>
        </div>
      </header>

      {loadError && <p role="alert" className={styles.error}>{loadError}</p>}
      {data?.notConnected && (
        <p className={styles.note}>The forecast is not available yet.</p>
      )}
      {data?.empty && <p className={styles.note}>No forecast yet. It will appear here after the next daily update.</p>}
      {!data && !loadError && <p className={styles.muted}>Loading…</p>}
      {data && !data.notConnected && !data.empty && <ForecastReport data={data} />}
    </section>
  )
}

function ForecastReport({ data }) {
  const names = new Map(data.products.map((product) => [product.sku, product.name]))
  const unsure = Object.keys(data.forecasts)
    .filter((sku) => data.forecasts[sku].lowConfidence)
    .map((sku) => names.get(sku) ?? sku)

  return (
    <>
      {data.sample && <p className={styles.note}>Sample data. Not real sales.</p>}

      <section className={styles.panel}>
        <h2>Restock list</h2>
        <p className={styles.subtitle}>Only a suggestion. The owner decides.</p>
        <ul className={styles.cards}>
          {data.reorder.map((row) => {
            const runsOut = row.suggestedOrderUnits > 0
            return (
              <li key={row.sku} className={styles.card}>
                <p className={styles.cardName}>{names.get(row.sku) ?? row.sku}</p>
                <span className={runsOut ? styles.pillWarn : styles.pillOk}>{runsOut ? 'Restock soon' : 'OK for now'}</span>
              </li>
            )
          })}
        </ul>
      </section>

      {unsure.length > 0 && (
        <p className={styles.plain}>
          We have few past sales for {joinNames(unsure)}, so treat these as rough guesses.
        </p>
      )}
    </>
  )
}

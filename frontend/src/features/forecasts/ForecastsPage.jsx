import { useEffect, useState } from 'react'
import { forecastsApi } from './forecastsApi.js'
import styles from './forecasts.module.css'

const shortDay = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', timeZone: 'UTC' })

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
          <p className={styles.lead}>What we expect to sell in the coming weeks, and what to restock.</p>
        </div>
      </header>

      {loadError && <p role="alert" className={styles.error}>{loadError}</p>}
      {data?.notConnected && (
        <p className={styles.note}>Not connected yet. The forecast will show here once the database is set up.</p>
      )}
      {data?.empty && <p className={styles.note}>No forecast yet. It will show here after the first nightly run.</p>}
      {!data && !loadError && <p className={styles.muted}>Loading…</p>}
      {data && !data.notConnected && !data.empty && <ForecastReport data={data} />}
    </section>
  )
}

function ForecastReport({ data }) {
  const names = new Map(data.products.map((product) => [product.sku, product.name]))
  const skus = Object.keys(data.forecasts).sort()
  const unsure = skus.filter((sku) => data.forecasts[sku].lowConfidence).map((sku) => names.get(sku) ?? sku)

  return (
    <>
      {data.sample && <p className={styles.note}>Sample data. Not real sales.</p>}

      <Panel title="Restock list" subtitle="This is only a suggestion. The owner decides.">
        <ul className={styles.cards}>
          {data.reorder.map((row) => {
            const runsOut = row.suggestedOrderUnits > 0
            return (
              <li key={row.sku} className={styles.card}>
                <div className={styles.grow}>
                  <p className={styles.cardName}>{names.get(row.sku) ?? row.sku}</p>
                  <p className={styles.cardText}>
                    {runsOut
                      ? 'Stock will run out before the next delivery.'
                      : 'Stock should last until the next delivery.'}
                  </p>
                </div>
                <span className={runsOut ? styles.pillWarn : styles.pillOk}>{runsOut ? 'Restock soon' : 'OK for now'}</span>
              </li>
            )
          })}
        </ul>
      </Panel>

      <Panel title="Next 8 weeks" subtitle="Taller bars mean more sales expected that week.">
        <ul className={styles.cards}>
          {skus.map((sku) => {
            const { weeks } = data.forecasts[sku]
            const name = names.get(sku) ?? sku
            const highest = Math.max(...weeks.map((week) => week.units), 1)
            return (
              <li key={sku} className={styles.card}>
                <div className={styles.grow}>
                  <p className={styles.cardName}>{name}</p>
                  <div className={styles.bars} role="img" aria-label={`Expected sales for ${name} over the next 8 weeks`}>
                    {weeks.map((week) => (
                      <span
                        key={week.weekStart}
                        className={styles.bar}
                        style={{ height: `${Math.max(4, Math.round((week.units / highest) * 100))}%` }}
                        title={shortDay.format(new Date(`${week.weekStart}T00:00:00Z`))}
                      />
                    ))}
                  </div>
                  <p className={styles.axis}>
                    <span>{shortDay.format(new Date(`${weeks[0].weekStart}T00:00:00Z`))}</span>
                    <span>{shortDay.format(new Date(`${weeks[weeks.length - 1].weekStart}T00:00:00Z`))}</span>
                  </p>
                </div>
              </li>
            )
          })}
        </ul>
      </Panel>

      <Panel title="Rough guesses" subtitle="Some products have few sales so far.">
        {unsure.length > 0 ? (
          <p className={styles.plain}>
            We do not have many past sales for {joinNames(unsure)}. Treat these as rough guesses.
          </p>
        ) : (
          <p className={styles.plain}>We have enough past sales for every product to make a fair guess.</p>
        )}
      </Panel>
    </>
  )
}

function Panel({ title, subtitle, children }) {
  return (
    <section className={styles.panel}>
      <div className={styles.panelHead}>
        <div>
          <h2>{title}</h2>
          <p className={styles.subtitle}>{subtitle}</p>
        </div>
      </div>
      {children}
    </section>
  )
}

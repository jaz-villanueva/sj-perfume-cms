import { useEffect, useState } from 'react'
import { forecastsApi } from '../forecasts/forecastsApi.js'
import styles from './dashboard.module.css'

const SHOWN = 3

// The first few products the Forecast page says to restock. It only suggests; the owner decides.
export default function RestockList() {
  const [result, setResult] = useState(null)
  const [loadError, setLoadError] = useState(false)

  useEffect(() => {
    let active = true
    forecastsApi
      .getForecasts()
      .then((data) => active && setResult(data))
      .catch(() => active && setLoadError(true))
    return () => {
      active = false
    }
  }, [])

  const connected = result !== null && !result.notConnected
  const restock = connected ? result.reorder.filter((row) => row.suggestedOrderUnits > 0).slice(0, SHOWN) : []

  return (
    <div className={styles.panel}>
      <h2>Restock list</h2>
      <p className={styles.subtitle}>Only a suggestion. The owner decides.</p>

      {loadError && <p role="alert" className={styles.error}>Could not load the restock list.</p>}
      {!result && !loadError && <p className={styles.muted}>Loading…</p>}
      {result?.notConnected && (
        <p className={styles.muted}>Not connected yet. It will show here once the database is set up.</p>
      )}
      {connected && restock.length === 0 && <p className={styles.muted}>Nothing needs restocking soon.</p>}
      {restock.length > 0 && (
        <ul className={styles.restockList}>
          {restock.map((row) => (
            <li key={row.sku}>
              <span>{row.name}</span>
              <span className={styles.muted}>Restock soon</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

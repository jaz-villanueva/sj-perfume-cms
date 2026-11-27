import { formatPeso } from '../sales/saleUtils.js'
import styles from './dashboard.module.css'

const salesWord = (n) => (n === 1 ? 'sale' : 'sales')

// Where sales come from: label and value on one line, bar underneath. Owners see money in;
// Staff see the number of sales only (FR-11).
export default function ChannelBreakdown({ rows, showRevenue = true }) {
  const measure = (row) => (showRevenue ? row.revenue : row.salesCount)
  const max = Math.max(0, ...rows.map(measure))

  return (
    <div className={styles.panel}>
      <h2>Where sales come from</h2>
      <p className={styles.subtitle}>{showRevenue ? 'Money in' : 'Sales'}</p>
      <ul className={styles.barList}>
        {rows.map((row) => (
          <li key={row.channel}>
            <div className={styles.barHeading}>
              <span>{row.label}</span>
              <span className={styles.barValue}>
                {showRevenue && `${formatPeso(row.revenue)} · `}
                {row.salesCount} {salesWord(row.salesCount)}
              </span>
            </div>
            <div className={styles.barTrack}>
              {measure(row) > 0 && <span className={styles.bar} style={{ width: `max(2px, ${(measure(row) / max) * 100}%)` }} />}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

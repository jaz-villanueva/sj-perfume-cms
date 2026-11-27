import { formatPeso } from '../sales/saleUtils.js'
import styles from './dashboard.module.css'

const salesWord = (n) => (n === 1 ? 'sale' : 'sales')

// Sales per channel: label and value on one line, bar underneath, so the bars keep their full
// width even in a narrow panel. Owners see revenue; Staff see the number of sales only (FR-11).
export default function ChannelBreakdown({ rows, showRevenue = true }) {
  const measure = (row) => (showRevenue ? row.revenue : row.salesCount)
  const max = Math.max(0, ...rows.map(measure))

  return (
    <div className={styles.panel}>
      <h2>Sales by channel</h2>
      <p className={styles.subtitle}>{showRevenue ? 'Revenue in the period' : 'Sales in the period'}</p>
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

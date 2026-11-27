import { channelLabel, formatDateTime, formatPeso } from '../sales/saleUtils.js'
import styles from './dashboard.module.css'

// The latest sales. The amount column is shown to Owners only (FR-11).
export default function RecentSales({ sales, showRevenue = true }) {
  return (
    <div className={styles.panel}>
      <h2>Latest sales</h2>
      <p className={styles.subtitle}>The last few sales, cancelled ones included</p>
      {sales.length === 0 ? (
        <p className={styles.muted}>No sales recorded yet.</p>
      ) : (
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Sale</th>
                <th scope="col">Date</th>
                <th scope="col">Channel</th>
                <th scope="col">Customer</th>
                {showRevenue && <th scope="col" className={styles.number}>Amount</th>}
              </tr>
            </thead>
            <tbody>
              {sales.map((sale) => (
                <tr key={sale.id} className={sale.status === 'voided' ? styles.voided : undefined}>
                  <td>
                    {sale.saleNo}
                    {sale.status === 'voided' && <span className={styles.sku}>cancelled</span>}
                  </td>
                  <td>{formatDateTime(sale.soldAt)}</td>
                  <td>{channelLabel(sale.channel)}</td>
                  <td>{sale.customerName ?? sale.resellerName ?? '—'}</td>
                  {showRevenue && <td className={styles.number}>{formatPeso(sale.total)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

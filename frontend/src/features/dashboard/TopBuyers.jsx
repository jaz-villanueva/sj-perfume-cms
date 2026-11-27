import { formatPeso } from '../sales/saleUtils.js'
import styles from './dashboard.module.css'

const KIND = { customer: 'Customer', reseller: 'Reseller' }

// Biggest buyers (FR-11). The money column is shown to Owners only.
export default function TopBuyers({ buyers, showRevenue = true }) {
  return (
    <div className={styles.panel}>
      <h2>Best customers</h2>
      <p className={styles.subtitle}>Who bought the most</p>
      {buyers.length === 0 ? (
        <p className={styles.muted}>No customers yet.</p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Customer</th>
              <th scope="col" className={styles.number}>Sales</th>
              {showRevenue && <th scope="col" className={styles.number}>Money in</th>}
            </tr>
          </thead>
          <tbody>
            {buyers.map((buyer) => (
              <tr key={buyer.key}>
                <td>
                  {buyer.name}
                  <span className={styles.sku}>{KIND[buyer.kind]}</span>
                </td>
                <td className={styles.number}>{buyer.salesCount}</td>
                {showRevenue && <td className={styles.number}>{formatPeso(buyer.revenue)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

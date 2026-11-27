import { formatPeso } from '../sales/saleUtils.js'
import styles from './dashboard.module.css'

// Best-selling products. The money column is shown to Owners only (FR-11).
export default function TopProducts({ products, showRevenue = true }) {
  return (
    <div className={styles.panel}>
      <h2>Best sellers</h2>
      <p className={styles.subtitle}>Most bottles sold</p>
      {products.length === 0 ? (
        <p className={styles.muted}>No sales yet.</p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Product</th>
              <th scope="col" className={styles.number}>Bottles</th>
              {showRevenue && <th scope="col" className={styles.number}>Money in</th>}
            </tr>
          </thead>
          <tbody>
            {products.map((product) => (
              <tr key={product.productId}>
                <td>
                  {product.name}
                  {product.sku && <span className={styles.sku}>{product.sku}</span>}
                </td>
                <td className={styles.number}>{product.units}</td>
                {showRevenue && <td className={styles.number}>{formatPeso(product.revenue)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

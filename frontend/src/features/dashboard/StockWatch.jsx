import styles from './dashboard.module.css'

const STATUS = {
  out: { label: 'Out of stock', className: styles.statusOut },
  low: { label: 'Low stock', className: styles.statusLow },
}

// Products that need restocking soon (FR-6). Status always shows as text, not colour alone.
export default function StockWatch({ products }) {
  return (
    <div className={styles.panel}>
      <h2>Running low</h2>
      <p className={styles.subtitle}>Time to restock</p>
      {products.length === 0 ? (
        <p className={styles.muted}>Nothing is running low.</p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Product</th>
              <th scope="col" className={styles.number}>In stock</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {products.map((product) => (
              <tr key={product.id}>
                <td>
                  {product.name}
                  {product.sku && <span className={styles.sku}>{product.sku}</span>}
                </td>
                <td className={styles.number}>{product.onHand}</td>
                <td>
                  <span className={`${styles.status} ${STATUS[product.status].className}`}>{STATUS[product.status].label}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

// The footer at the bottom of the public Catalog (FR-12). The message form stays closed until a visitor opens it.
import { useState } from 'react'
import MessageForm from './MessageForm.jsx'
import styles from './messages.module.css'

export default function CatalogFooter() {
  const [open, setOpen] = useState(false)

  return (
    <footer className={styles.footer} aria-labelledby="footer-heading">
      <div className={styles.footerInner}>
        <div className={styles.footerRow}>
          <div>
            <p className={styles.footerBand}>SJ Perfume Trading</p>
            <h2 id="footer-heading" className={styles.footerTitle}>Questions, orders or feedback?</h2>
            <p className={styles.footerText}>Send us a message and we will reply to your mobile or e-mail.</p>
          </div>
          <button
            type="button"
            className={styles.toggle}
            aria-expanded={open}
            aria-controls="message-panel"
            onClick={() => setOpen((value) => !value)}
          >
            {open ? 'Close' : 'Send a message'}
          </button>
        </div>

        <div id="message-panel" className={styles.panel} hidden={!open}>
          <MessageForm />
        </div>
      </div>
    </footer>
  )
}

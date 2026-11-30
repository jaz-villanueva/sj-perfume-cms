// Catalog messages for the Owner to read (FR-12). Everyone else gets a short note instead.
import { useEffect, useState } from 'react'
import { useAuth } from '../../app/auth.js'
import { formatMobile } from '../customers/customerUtils.js'
import { messagesApi } from './messagesApi.js'
import { kindLabel } from './messageUtils.js'
import styles from './messages.module.css'

const whenFormat = new Intl.DateTimeFormat('en-PH', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Manila',
})

export default function MessagesPage() {
  const { role } = useAuth()
  if (role !== 'owner') {
    return (
      <section className={styles.page}>
        <h1>Messages</h1>
        <p>Only the Owner can read messages from the Catalog.</p>
      </section>
    )
  }
  return <Inbox />
}

function Inbox() {
  const [messages, setMessages] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')

  useEffect(() => {
    let active = true
    messagesApi
      .listMessages()
      .then((list) => active && setMessages(list))
      .catch((error) => active && setLoadError(`Could not load messages: ${error.message}`))
    return () => {
      active = false
    }
  }, [])

  async function markRead(id) {
    setActionError('')
    try {
      const readAt = await messagesApi.markRead(id)
      setMessages((list) => list.map((m) => (m.id === id ? { ...m, readAt: m.readAt ?? readAt } : m)))
    } catch (error) {
      setActionError(error.message)
    }
  }

  const unread = messages?.filter((m) => !m.readAt).length ?? 0

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <p className={styles.band}>Sales</p>
        <h1 className={styles.title}>Messages</h1>
        <p className={styles.lead}>Questions and feedback sent from the Catalog.</p>
      </header>

      {messagesApi.isSample && <p className={styles.note}>Sample data. Not real messages.</p>}
      {loadError && <p role="alert" className={styles.error}>{loadError}</p>}
      {actionError && <p role="alert" className={styles.error}>{actionError}</p>}
      {!messages && !loadError && <p className={styles.muted}>Loading…</p>}

      {messages && messages.length === 0 && <p className={styles.muted}>No messages yet.</p>}

      {messages && messages.length > 0 && (
        <>
          <p className={styles.muted} role="status">
            {unread === 0 ? 'Nothing new.' : `${unread} new`}
          </p>
          <ul className={styles.list}>
            {messages.map((m) => (
              <li key={m.id} className={styles.card}>
                <div className={styles.cardHead}>
                  <p className={styles.cardName}>{m.name}</p>
                  <span className={m.readAt ? styles.tag : `${styles.tag} ${styles.tagNew}`}>
                    {m.readAt ? 'Read' : 'New'}
                  </span>
                </div>
                <p className={styles.meta}>
                  {kindLabel(m.kind)} · {whenFormat.format(new Date(m.createdAt))}
                </p>
                <p className={styles.meta}>{contactLine(m)}</p>
                <p className={styles.text}>{m.message}</p>
                {!m.readAt && (
                  <button
                    type="button"
                    className={`${styles.button} ${styles.secondary}`}
                    onClick={() => markRead(m.id)}
                  >
                    Mark as read
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

function contactLine(message) {
  return [message.mobile && formatMobile(message.mobile), message.email].filter(Boolean).join(' · ')
}

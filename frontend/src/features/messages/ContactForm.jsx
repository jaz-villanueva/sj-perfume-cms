// Contact and feedback form on the public Catalog (FR-12). Each message is saved for the Owner to read.
import { useState } from 'react'
import { messagesApi } from './messagesApi.js'
import { MESSAGE_KINDS, MESSAGE_MAX, messageRecord, validateMessage } from './messageUtils.js'
import styles from './messages.module.css'

const EMPTY = { kind: 'contact', name: '', mobile: '', email: '', message: '', consent: false }

export default function ContactForm() {
  const [draft, setDraft] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')
  const [sent, setSent] = useState(false)

  function update(field) {
    return (event) => {
      const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value
      setDraft((current) => ({ ...current, [field]: value }))
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSent(false)
    setSendError('')

    const found = validateMessage(draft)
    setErrors(found)
    if (Object.keys(found).length > 0) return

    setSending(true)
    try {
      await messagesApi.sendMessage(messageRecord(draft))
      setDraft(EMPTY)
      setErrors({})
      setSent(true)
    } catch (error) {
      setSendError(error.message)
    } finally {
      setSending(false)
    }
  }

  return (
    <section className={styles.contact} aria-labelledby="contact-heading">
      <h2 id="contact-heading">Contact us or send feedback</h2>
      <p className={styles.intro}>
        Questions about a fragrance or an order, or ideas to make things better? Send us a message and we will reply.
      </p>

      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="message-kind">What is this about?</label>
          <select id="message-kind" className={styles.select} value={draft.kind} onChange={update('kind')}>
            {MESSAGE_KINDS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="message-name">Your name</label>
          <input
            id="message-name"
            className={styles.input}
            type="text"
            autoComplete="name"
            maxLength={100}
            value={draft.name}
            onChange={update('name')}
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? 'message-name-error' : undefined}
          />
          {errors.name && <p id="message-name-error" className={styles.fieldError}>{errors.name}</p>}
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="message-mobile">Mobile number</label>
          <input
            id="message-mobile"
            className={styles.input}
            type="tel"
            autoComplete="tel"
            placeholder="0917 123 4567"
            value={draft.mobile}
            onChange={update('mobile')}
            aria-invalid={Boolean(errors.mobile)}
            aria-describedby={errors.mobile ? 'message-mobile-error' : undefined}
          />
          {errors.mobile && <p id="message-mobile-error" className={styles.fieldError}>{errors.mobile}</p>}
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="message-email">E-mail</label>
          <input
            id="message-email"
            className={styles.input}
            type="email"
            autoComplete="email"
            value={draft.email}
            onChange={update('email')}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? 'message-email-error' : undefined}
          />
          <p className={styles.intro}>Give a mobile number or an e-mail address, or both, so we can reply.</p>
          {errors.contact && <p className={styles.fieldError}>{errors.contact}</p>}
          {errors.email && <p id="message-email-error" className={styles.fieldError}>{errors.email}</p>}
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="message-text">Your message</label>
          <textarea
            id="message-text"
            className={styles.textarea}
            rows={5}
            maxLength={MESSAGE_MAX}
            value={draft.message}
            onChange={update('message')}
            aria-invalid={Boolean(errors.message)}
            aria-describedby={errors.message ? 'message-text-error' : undefined}
          />
          {errors.message && <p id="message-text-error" className={styles.fieldError}>{errors.message}</p>}
        </div>

        <div>
          <label className={styles.checkRow}>
            <input type="checkbox" checked={draft.consent} onChange={update('consent')} aria-invalid={Boolean(errors.consent)} />
            <span>I agree that SJ Perfume Trading may reply to me about this message.</span>
          </label>
          {errors.consent && <p className={styles.fieldError}>{errors.consent}</p>}
        </div>

        <p className={styles.privacy}>
          <strong>Privacy notice.</strong> We keep your name and contact details only to reply to this message.
          They are not shared with anyone else. You can ask us to remove them at any time (Data Privacy Act of 2012,
          RA 10173).
        </p>

        <button type="submit" className={styles.button} disabled={sending}>
          {sending ? 'Sending…' : 'Send message'}
        </button>

        {sent && <p role="status" className={styles.success}>Thank you. We have your message and will reply soon.</p>}
        {sendError && <p role="alert" className={styles.error}>{sendError}</p>}
      </form>
    </section>
  )
}

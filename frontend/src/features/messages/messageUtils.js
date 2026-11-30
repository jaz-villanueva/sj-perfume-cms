// Rules for contact and feedback messages sent from the public Catalog (FR-12, NFR-5).
import { normalizeMobile } from '../customers/customerUtils.js'

export const MESSAGE_KINDS = [
  { value: 'contact', label: 'Contact us' },
  { value: 'feedback', label: 'Send feedback' },
]

export const MESSAGE_MAX = 2000

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Returns an object of field errors. An empty object means the message can be sent.
export function validateMessage(draft) {
  const errors = {}
  if (!draft.name?.trim()) errors.name = 'Enter your name.'

  const mobile = normalizeMobile(draft.mobile)
  if (draft.mobile?.trim() && !mobile) {
    errors.mobile = 'Use an 11-digit mobile number, for example 0917 123 4567.'
  }
  const email = draft.email?.trim() ?? ''
  if (email && !EMAIL.test(email)) {
    errors.email = 'Enter a valid e-mail address, or leave it blank.'
  }
  if (!mobile && !email) {
    errors.contact = 'Give a mobile number or an e-mail address so we can reply.'
  }

  const message = draft.message?.trim() ?? ''
  if (!message) errors.message = 'Write your message.'
  else if (message.length > MESSAGE_MAX) errors.message = `Keep your message to ${MESSAGE_MAX} characters.`

  if (!draft.consent) errors.consent = 'Please agree to the privacy notice before sending.'
  return errors
}

// The values as they are sent to the database. Call only after validateMessage returns no errors.
export function messageRecord(draft) {
  return {
    kind: draft.kind,
    name: draft.name.trim(),
    mobile: normalizeMobile(draft.mobile),
    email: draft.email?.trim() || null,
    message: draft.message.trim(),
  }
}

export function kindLabel(kind) {
  return MESSAGE_KINDS.find((option) => option.value === kind)?.label ?? kind
}

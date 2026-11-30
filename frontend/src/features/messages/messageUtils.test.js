import { describe, expect, it } from 'vitest'
import { messageRecord, validateMessage } from './messageUtils.js'

const complete = {
  kind: 'feedback',
  name: '  Ana Reyes ',
  mobile: '0917 123 4567',
  email: '',
  message: '  Love the Rose Velvet.  ',
  consent: true,
}

describe('validateMessage', () => {
  it('accepts a complete message with a mobile number', () => {
    expect(validateMessage(complete)).toEqual({})
  })

  it('accepts an e-mail address instead of a mobile number', () => {
    expect(validateMessage({ ...complete, mobile: '', email: 'ana@example.com' })).toEqual({})
  })

  it('asks for a way to reply when neither a mobile number nor an e-mail is given', () => {
    expect(validateMessage({ ...complete, mobile: '' }).contact).toMatch(/so we can reply/)
  })

  it('rejects a mobile number that is not an 11-digit Philippine number', () => {
    expect(validateMessage({ ...complete, mobile: '12345' }).mobile).toMatch(/11-digit/)
  })

  it('rejects an e-mail address that is not valid', () => {
    expect(validateMessage({ ...complete, email: 'not-an-email' }).email).toMatch(/valid e-mail/)
  })

  it('needs a name, a message and consent', () => {
    const errors = validateMessage({ ...complete, name: ' ', message: '   ', consent: false })
    expect(errors.name).toBeTruthy()
    expect(errors.message).toBeTruthy()
    expect(errors.consent).toBeTruthy()
  })

  it('limits the message length', () => {
    expect(validateMessage({ ...complete, message: 'x'.repeat(2001) }).message).toMatch(/2000 characters/)
  })
})

describe('messageRecord', () => {
  it('trims the text and stores the mobile number in one format', () => {
    expect(messageRecord({ ...complete, mobile: '+63 917 123 4567' })).toEqual({
      kind: 'feedback',
      name: 'Ana Reyes',
      mobile: '09171234567',
      email: null,
      message: 'Love the Rose Velvet.',
    })
  })

  it('stores a blank mobile number as null and keeps the e-mail', () => {
    const record = messageRecord({ ...complete, mobile: '', email: ' ana@example.com ' })
    expect(record.mobile).toBeNull()
    expect(record.email).toBe('ana@example.com')
  })
})

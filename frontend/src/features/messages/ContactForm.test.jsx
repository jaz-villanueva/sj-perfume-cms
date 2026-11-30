import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ContactForm from './ContactForm.jsx'
import { messagesApi } from './messagesApi.js'

vi.mock('./messagesApi.js', () => ({
  messagesApi: { isSample: false, sendMessage: vi.fn() },
}))

function fill({ name = '', mobile = '', email = '', message = '', consent = false }) {
  fireEvent.change(screen.getByLabelText('Your name'), { target: { value: name } })
  fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: mobile } })
  fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: email } })
  fireEvent.change(screen.getByLabelText('Your message'), { target: { value: message } })
  if (consent) fireEvent.click(screen.getByRole('checkbox'))
}

describe('Catalog contact form', () => {
  beforeEach(() => {
    messagesApi.sendMessage.mockReset()
  })

  it('sends nothing and explains what is missing when the form is blank', () => {
    render(<ContactForm />)
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))

    expect(screen.getByText('Enter your name.')).toBeTruthy()
    expect(screen.getByText('Give a mobile number or an e-mail address so we can reply.')).toBeTruthy()
    expect(screen.getByText('Write your message.')).toBeTruthy()
    expect(screen.getByText('Please agree to the privacy notice before sending.')).toBeTruthy()
    expect(messagesApi.sendMessage).not.toHaveBeenCalled()
  })

  it('sends a complete message, then thanks the visitor', async () => {
    messagesApi.sendMessage.mockResolvedValueOnce(undefined)
    render(<ContactForm />)
    fill({ name: 'Ana Reyes', mobile: '0917 123 4567', message: 'Do you have Oud Noir?', consent: true })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Thank you. We have your message and will reply soon.')
    expect(messagesApi.sendMessage).toHaveBeenCalledWith({
      kind: 'contact',
      name: 'Ana Reyes',
      mobile: '09171234567',
      email: null,
      message: 'Do you have Oud Noir?',
    })
    expect(screen.getByLabelText('Your name').value).toBe('')
  })

  it('shows the reason when the message could not be sent', async () => {
    messagesApi.sendMessage.mockRejectedValueOnce(new Error('We could not send your message. Please try again.'))
    render(<ContactForm />)
    fill({ name: 'Ana Reyes', email: 'ana@example.com', message: 'Hello', consent: true })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('We could not send your message. Please try again.')
    expect(screen.getByLabelText('Your name').value).toBe('Ana Reyes')
  })
})

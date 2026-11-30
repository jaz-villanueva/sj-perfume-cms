import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import CatalogFooter from './CatalogFooter.jsx'

vi.mock('./messagesApi.js', () => ({
  messagesApi: { isSample: false, sendMessage: vi.fn() },
}))

describe('Catalog footer', () => {
  it('shows the business name and a button, with the message form closed', () => {
    render(<CatalogFooter />)

    expect(screen.getByRole('contentinfo')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Questions, orders or feedback?' })).toBeTruthy()
    const button = screen.getByRole('button', { name: 'Send a message' })
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(document.getElementById('message-panel').hidden).toBe(true)
  })

  it('opens the message form when the button is pressed, and closes it again', () => {
    render(<CatalogFooter />)
    const button = screen.getByRole('button', { name: 'Send a message' })

    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy()
    expect(document.getElementById('message-panel').hidden).toBe(false)
    expect(screen.getByLabelText('Your name')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(document.getElementById('message-panel').hidden).toBe(true)
  })
})

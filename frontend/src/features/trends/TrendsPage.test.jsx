import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import TrendsPage from './TrendsPage.jsx'

describe('Sales over time page', () => {
  it('shows sales each week, each month, and one product, in plain words', async () => {
    render(<TrendsPage />)
    expect(await screen.findByRole('heading', { name: 'Sales each week' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Sales each month' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'One product over time' })).toBeTruthy()
    expect(screen.getByText('Sample data. Not real sales.')).toBeTruthy()
  })
})

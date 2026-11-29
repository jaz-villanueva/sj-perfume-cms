import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import ForecastsPage from './ForecastsPage.jsx'

describe('Forecast page (sample data)', () => {
  it('shows one plain restock list with a note that it is only a suggestion', async () => {
    render(<ForecastsPage />)
    await screen.findByRole('heading', { name: 'Restock list' })

    expect(screen.getByText('Only a suggestion. The owner decides.')).toBeTruthy()
    expect(screen.getByText('Sample data. Not real sales.')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Next 8 weeks' })).toBeNull()
  })

  it('shows one status word per product', async () => {
    render(<ForecastsPage />)
    await screen.findByRole('heading', { name: 'Restock list' })

    expect(screen.getAllByText('Restock soon').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/OK for now|Restock soon/).length).toBeGreaterThan(1)
  })

  it('names the products with few past sales and shows no peso amounts', async () => {
    render(<ForecastsPage />)
    await screen.findByRole('heading', { name: 'Restock list' })

    expect(screen.getByText(/treat these as rough guesses/)).toBeTruthy()
    expect(document.body.textContent).not.toMatch('₱')
  })
})

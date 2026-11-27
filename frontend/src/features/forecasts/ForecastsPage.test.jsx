import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import ForecastsPage from './ForecastsPage.jsx'

describe('Forecast page (sample data)', () => {
  it('shows the restock list and the next 8 weeks in plain words', async () => {
    render(<ForecastsPage />)
    await screen.findByRole('heading', { name: 'Restock list' })

    expect(screen.getByText('This is only a suggestion. The owner decides.')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Next 8 weeks' })).toBeTruthy()
    expect(screen.getByText('Sample data. Not real sales.')).toBeTruthy()
  })

  it('tells the owner when a product will run out', async () => {
    render(<ForecastsPage />)
    await screen.findByRole('heading', { name: 'Restock list' })

    expect(screen.getAllByText('Restock soon').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Stock will run out before the next delivery.').length).toBeGreaterThan(0)
  })

  it('names the products with few past sales and shows no peso amounts', async () => {
    render(<ForecastsPage />)
    await screen.findByRole('heading', { name: 'Rough guesses' })

    expect(screen.getByText(/Treat these as rough guesses/)).toBeTruthy()
    expect(document.body.textContent).not.toMatch('₱')
  })
})

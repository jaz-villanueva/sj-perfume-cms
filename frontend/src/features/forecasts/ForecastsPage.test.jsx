import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import ForecastsPage from './ForecastsPage.jsx'

describe('Forecasts page (sample data)', () => {
  it('labels the forecast as estimates and the reorder list as advisory', async () => {
    render(<ForecastsPage />)
    await screen.findByRole('heading', { name: 'Reorder suggestions' })

    expect(screen.getByText(/Advisory, from the forecast and current stock/)).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Forecast, next 8 weeks' })).toBeTruthy()
    expect(screen.getByText(/Estimated units per week/)).toBeTruthy()
    expect(screen.getByText(/Showing sample data/)).toBeTruthy()
    expect(screen.getByText(/Generated/)).toBeTruthy()
  })

  it('suggests an order for a product with no stock on hand', async () => {
    render(<ForecastsPage />)
    await screen.findByRole('heading', { name: 'Reorder suggestions' })

    const row = screen.getAllByText('Oud Noir Extrait')[0].closest('tr')
    expect(row.textContent).toMatch(/\d+ units/)
  })

  it('flags low-confidence products and shows no peso amounts', async () => {
    render(<ForecastsPage />)
    await screen.findByRole('heading', { name: 'Reorder suggestions' })

    expect(screen.getAllByText('Low confidence').length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { name: 'Limitations' })).toBeTruthy()
    expect(document.body.textContent).not.toMatch('₱')
  })
})

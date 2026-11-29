import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ForecastsPage from './ForecastsPage.jsx'

// The database has no stored run yet, so the page should say so in plain words.
vi.mock('./forecastsApi.js', () => ({
  forecastsApi: { isSample: false, getForecasts: async () => ({ empty: true }) },
}))

describe('Forecast page before the first forecast is stored', () => {
  it('says no forecast is ready yet, and shows no restock list', async () => {
    render(<ForecastsPage />)
    expect(await screen.findByText('No forecast yet. It will appear here after the next daily update.')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Restock list' })).toBeNull()
  })
})

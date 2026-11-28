import { describe, expect, it } from 'vitest'
import { fromLatestForecast, isMissingForecastFunction } from './forecastsApi.js'

describe('forecast database reads', () => {
  it('treats a missing function as "not set up yet", in both error codes it can come back with', () => {
    expect(isMissingForecastFunction({ code: 'PGRST202' })).toBe(true)
    expect(isMissingForecastFunction({ code: '42883' })).toBe(true)
    expect(isMissingForecastFunction({ code: '42501' })).toBe(false)
    expect(isMissingForecastFunction(null)).toBe(false)
  })

  it('shows "no forecast yet" when the nightly job has not stored a run', () => {
    expect(fromLatestForecast(null)).toEqual({ empty: true })
  })

  it('passes a stored run through unchanged', () => {
    const run = { sample: false, products: [], forecasts: {}, reorder: [] }
    expect(fromLatestForecast(run)).toBe(run)
  })
})

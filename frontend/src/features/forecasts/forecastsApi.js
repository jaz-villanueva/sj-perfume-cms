// Data for the Forecasts page (FR-14, FR-15). Forecasts are estimates: the page only reads them.
// Sample mode reads forecastSample.json, the output of the forecasting package run on synthetic history
// (forecasting/scripts/build_sample_forecasts.py). Database mode reads the latest stored run with
// latest_forecast() (supabase/drafts/forecast_tables.sql), which the nightly job fills
// (forecasting/scripts/nightly_forecast.py).
import { supabase } from '../../lib/supabase.js'
import sample from './forecastSample.json'

const isSample = !supabase

// PostgREST reports a missing function as PGRST202; Postgres reports it as 42883. Either means the
// forecast part of the database is not set up yet.
export function isMissingForecastFunction(error) {
  return error?.code === 'PGRST202' || error?.code === '42883'
}

// The function returns null until the nightly job has stored a run.
export function fromLatestForecast(data) {
  return data ?? { empty: true }
}

export const forecastsApi = {
  isSample,
  async getForecasts() {
    if (isSample) return sample
    const { data, error } = await supabase.rpc('latest_forecast')
    if (error) {
      if (isMissingForecastFunction(error)) return { notConnected: true }
      throw new Error(error.hint || error.message)
    }
    return fromLatestForecast(data)
  },
}

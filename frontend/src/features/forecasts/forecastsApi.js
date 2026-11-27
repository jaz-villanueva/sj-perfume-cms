// Data for the Forecasts page (FR-14, FR-15). Forecasts are estimates: the page only reads them.
// Sample mode reads forecastSample.json, the output of the forecasting package run on synthetic history
// (forecasting/scripts/build_sample_forecasts.py). Database mode has nothing to read yet: the nightly job
// that writes forecasts is not built, and it needs the client's data first.
import { supabase } from '../../lib/supabase.js'
import sample from './forecastSample.json'

const isSample = !supabase

export const forecastsApi = {
  isSample,
  async getForecasts() {
    return isSample ? sample : { notConnected: true }
  },
}

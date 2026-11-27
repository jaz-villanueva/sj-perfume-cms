# Forecasts and reorder suggestions

**Owner:** Member 3 — Analytics, Forecasting & Infrastructure (Jaz Villanueva)

## Requirements (SRS v1.2)

- **FR-14 Forecasting:** estimate future sales or demand by product and period from historical data. Show the forecast horizon, the assumptions and the confidence or limitations.
  - The model is **not chosen yet** (SRS §5). Candidates: naive, moving average, simple exponential smoothing, Holt, or a machine-learning model if the data justifies it.
  - A weekly forecast for the next 8 weeks is preferred.
- **FR-15 Stock-demand planning:** projected stock needs, low-stock risk and advisory reorder suggestions, traceable to the displayed forecast and current stock. Suggestions never place supplier orders; the Owner decides.
- **NFR-11:** label every value as an estimate, and show the period, the date it was generated and any data limitations. Products with little history are flagged as low confidence.
- **NFR-12:** evaluate forecasts on held-out history against a simple baseline, and report the method and the results.

## What's on it

| Panel | Shows |
|---|---|
| Reorder suggestions | Per product: on hand, reorder level, projected stock after the lead time, suggested order, and the reason. Advisory only. |
| Forecast, next 8 weeks | Estimated units per week, the method used, and a low-confidence flag. Every value is an estimate. |
| How accurate are these? | The backtest for the method used: WAPE, MASE, and how the method was chosen. |
| Limitations | The plain-language limitations for each product. |

The page shows the generation time and the forecast weeks. The method choice is a default, pending the client's data review (SRS section 5).

## Data

`forecastsApi.js` returns the same shape in both modes.

- **Sample mode** (default, no Supabase client): `forecastSample.json`. It is the output of the forecasting package run on synthetic, seeded history for the five sample products. It is not client data. Rebuild it with `forecasting/scripts/build_sample_forecasts.py`.
- **Database mode:** the page shows "not connected". The nightly job that writes forecasts to the database is not built, and it needs the client's data first (see `forecasting/README.md`, "Not built yet").

## Notes

- The nightly Python job in `/forecasting` computes the forecasts; this page only reads them.
- The reorder formula is provisional. It is shown on the page as provisional until the client confirms it.

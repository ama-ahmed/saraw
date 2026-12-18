# 0023. Stock page: keep Lightweight Charts, not the full TradingView library

Status: accepted · Date: 2026-12-18 · Revisits 0016 (draw the price chart with Lightweight
Charts, loaded on demand)

## Context
The user chose the trading-desk design for the stock page (OpenSpec change
`stock-detail-desk`) and asked whether the full TradingView chart should replace the current
one, knowing it weighs several megabytes. The page draws simulated prices from our own server,
the first JavaScript download must stay at most 200 KB gzipped, and the stock list must keep
110+ FPS on the user's 120 Hz Mac.

## Options
- A. Keep Lightweight Charts (TradingView's open-source library, Apache 2.0), as in 0016. The
  chart chunk is 55.9 KB gzipped in today's build and loads only on a stock page.
- B. TradingView Advanced Charts (the full charting library): drawing tools, indicators,
  studies. Not an npm package: access is granted by TradingView on application under its
  terms; several megabytes of static files; data through a datafeed adapter we would write.
- C. A TradingView embedded widget (an iframe from TradingView): no build cost, but it shows
  TradingView's own market data, not our simulated prices, so the chart would disagree with
  the price on the page.

## Decision
A. The design needs a line, a price and time scale, markers for the high and low, a previous
close line and a crosshair readout; Lightweight Charts has all of these. B adds features the
brief does not ask for at a large cost in size, setup and licensing; C shows the wrong data.

## Trade-offs
- No drawing tools or indicators. If a later feature needs candles or a volume histogram,
  Lightweight Charts has those series too, but the history endpoint would have to send open,
  high, low, close and volume per point: a contract addition, not a library change.

## When to revisit
- If the product needs technical analysis tools (drawings, studies) on real market data.

## Evidence
- `pnpm build` on main: `PriceChart-*.js` 170.82 KB, 55.92 KB gzipped; first JS 190.10 KB
  gzipped.

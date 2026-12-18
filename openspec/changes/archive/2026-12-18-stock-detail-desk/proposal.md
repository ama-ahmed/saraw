# Proposal: the stock page as a trading desk

## Why

The stock page shows a name, a price, four small range tabs and one chart, and nothing else,
though the app already has more to say about a stock: its day range, volume, market cap, how it
moved over each range, and every price update. The user compared three designs on the design
canvas ("Stock list design options", row "Stock detail page: three directions") and chose G,
the trading desk, with the return cards moved above the chart.

## What Changes

- **A compact header on one line:** the "Markets" back link, the avatar, the symbol, the company
  name (still the page's main heading), the sector, the Live chip and the watch star.
- **Range cards above the chart:** four cards, "Past day", "Past week", "Past month", "Past
  year". Each shows the stock's signed change over that range and its low and high, and each is
  the tab that picks the chart's range (they replace the small 1D/1W/1M/1Y tabs). The page asks
  for the four histories when it opens, so every card has its figures. The change and the
  low and high follow the live price.
- **Chart heading and marks:** "AAPL over the past day −0.35%" above the chart; the line in the
  gain or loss colour of that change; the highest and lowest points labelled; on 1D a dashed
  line at the previous close.
- **A price panel on the right:** the live price (with its flash) and change since previous
  close, a day range bar with a marker at the price, today's volume next to the average volume,
  the previous close and the market cap.
- **Live ticks under it:** the last nine price updates of this stock since the page opened,
  newest first, each with its time, direction, price and change from the update before.
- **Layout:** two columns from 1,024 px (cards and chart; price panel and ticks), one column
  below: header, price panel, cards (two by two on a phone), chart, ticks.
- **No contract change.** Everything comes from data the app already gets: quotes (`price`,
  `change`, `low`, `high`, `volume`), the stock list (`marketCap`, `averageVolume`) and the
  history endpoint. The previous close is `price − change`.
- **The chart library stays Lightweight Charts.** The full TradingView library was considered
  and left out (decision note 0023).

## Capabilities

### Modified Capabilities
- `stock-detail`: "Range tabs" (cards above the chart) and "Desktop and phone layout"; added
  "Range returns", "Chart heading and marks", "Price panel" and "Live ticks".

## Impact

- Web only: `apps/web/src/detail/` (the page, a range cards component, the price panel, the
  ticks list, the chart's colour, markers and previous close line), their unit tests,
  `docs/design.md` (the Stock page section), e2e and `@ui` tests of the stock page.
- Three more history requests when a stock page opens (one per range, cached like the first).
- No server, contract or package change.

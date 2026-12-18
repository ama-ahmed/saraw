# Design: the stock page as a trading desk

## Decisions

- **Range cards are the tabs.** A `tablist` named "Range" of four `tab`s ("Past day" … "Past
  year"), the selected one `aria-selected`, arrow keys moving between them, `?range=` as now. A
  card holds three lines: the range's name, its signed change % (gain, loss or ink-muted, 20/24
  700) and "low – high" (12/16 ink-muted). Selected: `accent-tint` background, 1 px `accent`
  border. The old `RangeTabs` goes.
- **Four histories.** The page asks for all four ranges at once with the same React Query keys
  the chart uses, so picking a card shows a chart already loaded. A card whose history has not
  arrived shows `—` and still picks its range; one whose history failed shows `—` too (the
  chart shows the error when that range is picked).
- **Returns follow the price.** A card's change is from the first point of its history to the
  latest price; its low and high take in the latest price. Each card reads the live price with
  the same per-symbol hook as the price, so a tick re-renders the four cards only, never the
  page (rule 6). The chart's text alternative stays from the loaded points only.
- **Chart marks.** The heading "{SYMBOL} over the past {range}" with the range's change. The
  line and area take the gain or loss colour of that change (ink-muted when unchanged); the
  signed change in the heading says the direction, so colour is never alone. The highest and
  lowest points get series markers labelled "High $X" and "Low $Y". On 1D a dashed price line
  at the previous close labelled "Previous close". Markers are recomputed when the live price
  sets a new high or low, not on every tick.
- **Price panel.** Price, change and change % since previous close (the existing `LivePrice`),
  then "Day range" (quote `low` and `high`, a 6 px track with a marker at the price), then rows:
  "Volume", "Average volume", "Previous close" (`price − change`) and "Market cap". `—` until
  the first quote; market cap and average volume from the cached stock list. A share of the
  average day ("N% of an average day") was planned and dropped during the build: the quote's
  volume counts since the server started (thousands) while `averageVolume` is a real-size day
  (tens of millions), so it read "0%" for every stock.
- **Live ticks.** A list of the last nine quotes of this symbol since the page opened, kept in
  the ticks component's own state (rule 6: not in React Query, not in the page). Each row: local
  time `HH:MM:SS`, ▲ or ▼, the price in its colour and the signed change from the previous
  update; the newest row tints once under the flash rules. Not a live region. Before the first
  update: "Waiting for the first update…". About 10 renders a second of a 9-row list: small.
- **Layout.** From 1,024 px a grid `minmax(0, 1fr) 360px`: left the cards then the chart (380 px
  high), right the price panel then the ticks. Below 1,024 px one column: price panel, cards
  (four across, two by two under 640 px), chart (280 px), ticks. Header on one line, wrapping on
  a phone.
- **Watch star stays as it is** (its name and behaviour belong to the watchlist spec).

## Risks / Trade-offs

- **Three extra history requests per stock page.** Small JSON, cached for the same time as the
  chart's; picking another range then costs nothing.
- **Live ticks are only this visit's.** The server keeps no tick history; the list starts empty
  each time the page opens. Said in the empty state.
- **Volume and average volume are not comparable** (a server run against a real-size day), so
  they are shown side by side, not as a share.

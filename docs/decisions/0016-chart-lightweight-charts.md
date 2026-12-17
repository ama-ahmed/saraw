# 0016. Draw the price chart with Lightweight Charts, loaded on demand

Status: accepted · Date: 2026-12-17

## Context
The stock page shows a price history chart for 1D, 1W, 1M and 1Y (288 to 365 points) whose last
point follows the live price, up to 60 quotes a second, without re-rendering React per tick
(`live-data-ui`). The first JavaScript download must stay at or under 200 KB gzipped (176 KB
used), so the chart has to load on demand; its own size still matters on a phone opening a
stock page. It must work with touch, show the price under the pointer, and have a text
alternative.

## Options
- A. TradingView Lightweight Charts: canvas, made for price series.
- B. uPlot: canvas, minimal and very fast time-series charts.
- C. Recharts: SVG components rendered by React.
- D. Our own SVG or canvas line.

## Decision
A, in its own chunk with the chart component, imported when a stock page opens.

## Trade-offs
| | A. Lightweight Charts | B. uPlot | C. Recharts | D. Our own |
|---|---|---|---|---|
| Size, whole package gzipped (bundlejs / Bundlephobia, 2026-12-17) | 65 KB (v5.4) | 23 KB (v1.6) | 178 KB (v3.11) | a few KB |
| Rendering | Canvas | Canvas | SVG through React | Our choice |
| Live updates | `series.update()` moves the last point or adds one, no redraw of the data | `setData()` with new arrays | New props, React reconciles | Ours |
| Crosshair, price scale, last-value label, touch | Built in | Cursor and legend built in; touch and a styled label are ours | Tooltip built in | All ours |
| Spacing of points | Evenly, by index (fine: one point per interval) | By time | By time | Our choice |
| License | Apache-2.0, asks for a TradingView credit | MIT | MIT | |

What we give up: about 40 KB more than uPlot on the stock page's first visit (roughly 0.1 s on a
phone on 4G), points spaced by index rather than by time (so live ticks update the last point and
add one per interval instead of one per tick), and a "Chart by TradingView" credit under the
chart. In return, the crosshair, scales, last-value label and touch behaviour are already built and
tested, which is code our agents would otherwise write and we would review.

C was ruled out by the render rule: a tick would go through React. D would be small but would
rebuild A's features by hand.

## When to revisit
If the chart's chunk measurably slows the stock page on phones, or we need many charts on one
screen (sparklines in the list or watchlist): uPlot or our own SVG for those.

## Evidence
- Sizes from bundlejs (lightweight-charts, uplot) and Bundlephobia (recharts), whole package,
  2026-12-17. License from the library's LICENSE file (Apache-2.0).
- Measured in the build (`e2e/perf/size.spec.ts`, 2026-12-17): the chart chunk
  `PriceChart-*.js` (Lightweight Charts and our chart component) is 55.0 KB gzipped
  (55,027 B), loaded only by the stock page. The first download does not hold it: 185.7 KB
  gzipped of 200 KB, the growth from 176.1 KB being the router and the page itself (0015).

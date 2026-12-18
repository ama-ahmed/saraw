# 0024. Stock page: one endpoint for a stock's details and range figures

Status: accepted · Date: 2026-12-18 · Revisits the data sources of the stock page (features 3
and 10)

## Context
Opening a stock page made five calls: the whole stock list (`GET /api/stocks?count=151`, about
3 KB gzipped) only to read one stock's name, sector, market cap and average volume, and the four
histories (about 48 KB gzipped), three of them only for the range cards' figures (change and
low to high). The user saw both in the network panel and asked for fewer calls (OpenSpec change
`stock-summary`).

## Options
- A. A new endpoint, `GET /api/stocks/{symbol}`: the stock's list fields plus, per range, the
  first, lowest and highest price of the history that range would return now (about 1 KB).
  The page makes two calls: this one and the selected range's history.
- B. Web only: keep the list call, load only the selected range's history. The other cards show
  their name only until picked, so the cards lose the figures that make the desk design work.
- C. Keep five calls.
- Also considered and dropped: the range figures inside the stock list (every list row would pay
  for one page's need); one endpoint per range (four calls again).

## Decision
A, chosen by the user. Two calls (about 11 KB on 1D) instead of five (about 51 KB), the cards
keep their live figures, and the page no longer depends on the list. The server builds the
figures with the same history function as the history endpoint, so they agree by construction.
`Cache-Control: public, max-age=60`, the 1D history's lifetime, because the 1D figures move
every 5 minutes.

## Trade-offs
- One more endpoint to document and keep in both apps' types. It is an addition within
  version 1.
- The cards other than the selected one use figures from the moment the page opened; after a
  few minutes the 1D `first` can be one 5-minute step older than a fresh history. The selected
  card uses its own loaded history so it always matches the chart heading.
- The new web app needs the new server: with no summary and no cached list it shows "Couldn't
  load this stock" instead of falling back to the list. Deploy order (server first) covers it.
- The dev-only double calls (React StrictMode mounting a new screen twice) are not addressed;
  the production build calls once. The user chose to leave them.

## When to revisit
- If the page needs more per-stock figures (a stock's own news, fundamentals), they belong in
  this endpoint, not in the list.

## Evidence
- Network panel on `/stocks/AAPL` before the change: `count=151` list 3,131 B, histories 1D
  10,400 B, 1W 12,109 B, 1M 12,974 B, 1Y 13,163 B (gzipped sizes from the running server).

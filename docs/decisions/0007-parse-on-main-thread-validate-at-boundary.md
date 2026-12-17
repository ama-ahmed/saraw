# 0007. Parse socket messages on the main thread and validate them at the boundary

Status: accepted (to implement in the market data stream feature) · Date: 2026-12-17

## Context
The prototype parsed JSON in one web worker and formatted it in a second one, copying the
data back and forth four times per message. The concern behind it: a bad message must not
break the view.

## Decision
Parse on the main thread inside one `decode(raw)` function: `JSON.parse` in try/catch, then
zod `safeParse` against the web app's own schema for the message (see 0011). Invalid messages are dropped, counted and logged, so
they never reach the store or React. Each area has its own error boundary; formatters
render a dash for missing numbers.

## Why
- An exception in a socket message handler fails that message, not the view. React only
  tears down the screen for errors thrown while rendering, and validation stops bad data
  before rendering.
- Messages are a few KB; parsing takes well under a millisecond (measured below). Copying a
  parsed object back from a worker costs about as much as parsing it.

## When to revisit
If profiling at the highest tick rate shows long tasks from decoding, move `decode` into a
worker. Only that function changes.

## Evidence
- Decoding a `quotes` message with 1,000 quotes (`JSON.parse` plus zod): median 0.47 ms, max
  1.09 ms over 200 runs (`apps/web/src/market/protocol/decodeCost.test.ts`, 2026-12-17; the
  test fails above 2 ms).
- The stress run (5,000 stocks, 60 updates a second, 10 s) had no long animation frame, so
  there is no reason yet to move `decode` into a worker.

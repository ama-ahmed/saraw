# 0009. Quality targets, measured by hand and in CI

Status: accepted · Date: 2026-12-17

## Context
The first proposal was 55+ FPS. The user measured tablecn's live grid at 110-120 FPS with
5,000 rows and 60 ticks/s on a 120 Hz Mac, so 55 FPS would be a regression against a known
alternative.

## Decision
- Stock list, 5,000 rows, 60 ticks/s: at least 110 FPS on the 120 Hz Mac, checked by hand
  and recorded here.
- Automated proxy (headless Chromium cannot run at 120 Hz): p95 frame work under 8 ms (one
  120 Hz frame is 8.3 ms) and no long animation frame over 50 ms during a 10 s run.
- First JavaScript download at most 200 KB gzipped; the chart loads on demand.
- Zero serious or critical axe violations.
- `pnpm check` and the Playwright suite pass.

All of these are blocking in the evaluate loop.

## Evidence
To be filled in after the stock list feature: hand-measured FPS, the perf spec's numbers.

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
Automated proxy, headless Chromium on a production build, 5,000 stocks at 60 updates a second,
10 s (5 s still, 5 s scrolling), `e2e/perf/stress.spec.ts`, every run during the build
(2026-12-17):
- Frame work p50 2.1 to 2.7 ms, p95 3.2 to 4.0 ms (target under 8 ms), max 4.4 to 10.7 ms.
- Long animation frames: 0 in every run (target: none over 50 ms).
- Messages received: 56 to 59 per second (floor 50). Rows updated: 74 to 96 per second.

First JavaScript download (`e2e/perf/size.spec.ts`): 175.7 to 176.1 KB gzipped (budget 200 KB).

After the stock detail feature (2026-12-17): first download 185.7 KB gzipped (185,669 B); the
chart loads on demand in its own 55.0 KB gzipped chunk (0016). Stress run on the same build:
frame work p50 2.2 ms, p95 3.6 ms, max 5.7 ms, 0 long animation frames, 56 messages a second.

After the watchlist (2026-12-17): first download 188.2 KB gzipped (188,180 B); stress run with
the star column: frame work p50 2.5 to 3.1 ms, p95 4.0 to 4.7 ms, max 4.8 to 5.3 ms, 0 long
animation frames, 54 messages a second.

After hardening, the final build (2026-12-18): first download 188.6 KB gzipped (188,626 B),
chart chunk 55.0 KB; stress run: frame work p50 2.1 ms, p95 3.6 ms, max 4.8 ms, 0 long
animation frames, 55 messages a second, 101 rows updated a second.

Hand-measured FPS on the user's 120 Hz Mac (target 110+): to be filled in.

---
name: e2e-testing
description: How tests are written and run in this repo - Vitest unit and example (contract) tests, Playwright end-to-end, screenshot, accessibility (axe) and performance specs, all with browsers kept inside the project. Use when writing, running or reviewing tests.
---

# Testing in this repo

## Layers

| Layer | Tool | Where | Runs in |
|---|---|---|---|
| Unit | Vitest | next to the code, `*.test.ts(x)` | `pnpm test` |
| Contract (examples) | Vitest + JSON examples from `docs/api/examples` | each app tests its own side | `pnpm test` |
| End-to-end | `@playwright/test` | `e2e/*.spec.ts` | `pnpm e2e` |
| UI review | Playwright screenshots, tagged `@ui` | `e2e/ui/*.spec.ts` | `pnpm e2e --grep @ui` |
| Accessibility | `@axe-core/playwright` | inside the `@ui` specs | `pnpm e2e --grep @ui` |
| Performance | Playwright + browser performance APIs, tagged `@perf` | `e2e/perf/*.spec.ts` | `pnpm e2e:perf` |
| Separate deployment | Playwright on the built apps, two origins | `e2e/smoke/*.spec.ts` | `pnpm e2e:smoke` |

The Playwright packages are added with the first UI feature, after approval.

## Keep it inside the project

- `PLAYWRIGHT_BROWSERS_PATH=0` (set in `.claude/settings.json`) installs browsers into
  `node_modules`, not `~/Library/Caches`. Install with `pnpm e2e:install`.
- The configs live in `e2e/` (`playwright.config.ts`, `playwright.smoke.config.ts`); the root
  scripts pass them, so run Playwright through `pnpm e2e`, `pnpm e2e:perf` and `pnpm e2e:smoke`
  (extra arguments go through: `pnpm e2e <spec> -g "<test>"`).
- They start their own copies of both apps and stop them afterwards: servers on 8180 and 8181,
  web on 5180 and 5181; the smoke test on 8280, 5280 and 5281. Never use 8080 or 5173: a
  developer's `pnpm dev` may hold them. Never leave dev servers running.

## Writing specs

- Select by role and name (`getByRole('row', { name: /AAPL/ })`), not CSS classes.
- Live data: wait for a condition with `expect.poll` or `toHaveText` with a timeout. No
  fixed `waitForTimeout`.
- Two viewports: desktop 1280x800 and phone 375x812.
- Screenshots go to `test-results/screens/<feature>/<screen>-<viewport>.png`.
- Axe: fail on `serious` and `critical` violations; list the rest in the report.

## Performance spec

Run the list at 5,000 rows and 60 ticks/s for 10 s and measure:
- frame work per frame via `requestAnimationFrame` timestamps, and long animation frames via
  `PerformanceObserver({ type: 'long-animation-frame' })`;
- pass when p95 frame work is under 8 ms and no long animation frame exceeds 50 ms.

Headless Chromium does not run at 120 Hz, so these are a proxy. The real target (110+ FPS on
the user's 120 Hz Mac) is checked by hand and recorded in the decision note.

## Reporting

A failing test is a blocking finding: give the spec name, the assertion and the output. Never
weaken an assertion to make it pass.

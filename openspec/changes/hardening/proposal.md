# Proposal

## Why

The last change before the take-home is handed in. The four features work, but a reviewer who
deploys the two apps separately, as decision 0011 promises, would hit gaps: the server's `start`
needs `tsx`, a dev tool, at runtime; a bad `PORT` fails with a stack trace; nothing tests the
two apps on different origins; and a render error outside the list and the chart blanks the
page. The run logs also left a few small faults that a user can see. This change closes them,
so the final README can describe a project that runs and deploys as written.

## What Changes

- **Server production build.** `pnpm --filter @app/server build` compiles `src` to plain
  JavaScript in `apps/server/dist` with the TypeScript compiler the repo already has. `start`
  runs `node dist/index.js`, so a production install needs only the three runtime packages.
  `dev` keeps `tsx watch`. The root `pnpm build` builds both apps.
- **Settings checked at start.** `PORT` (a whole number from 0 to 65,535; 0 picks a free port),
  `HOST` (not empty), `CORS_ORIGIN` and `STOCK_COUNT` are all read before anything starts. If any
  is unusable, the server prints one message that lists every problem with the expected form,
  and exits with code 1 and no stack trace.
- **Graceful shutdown.** On `SIGTERM` or `SIGINT` the server stops taking connections, closes
  every price socket with close code **1001** ("going away"), stops the simulator and exits 0.
  If that takes more than 5 seconds, it exits 1. The web app already reconnects after any close
  but 4000, so clients move to the next server run on their own.
- **Web build checks `VITE_API_URL`.** An unusable value (not `http` or `https`, or with a query
  or a hash) stops `vite build` with a message, instead of producing a page that cannot connect.
- **Separate-deploy smoke test.** A new Playwright config, `pnpm e2e:smoke`, runs the way two
  deployments would: the built server with `node` on one port, and the built web app (with
  `VITE_API_URL` pointing at that server) served as plain files on another, with `CORS_ORIGIN`
  set. It checks that the list loads across origins, prices arrive, and a deep link to a stock
  page draws its chart. It stays out of `pnpm e2e`, which would otherwise build twice more.
- **A last-resort error boundary.** A render error that the list's and the chart's own
  boundaries do not catch shows a "Something went wrong" screen with "Reload page" and "Go to
  Markets", instead of a blank page. It clears when the address changes.
- **Small faults from the run logs a user can see:**
  - a phone card's company name narrows when the first price arrives;
  - the empty state's dashed border is too faint to see (under 3:1);
  - changing the chart range rewrites how the rest of the address is encoded (`a%20b` becomes
    `a+b`);
  - "Chart by TradingView" shows while the chart's code is still loading;
  - a symbol over 100 characters gets "No endpoint for GET …" instead of "No stock with the
    symbol …".
- **Flaky tests from the run logs:** the server's "expected snapshot" test and the phone `@ui`
  loading screenshot. Find the cause of each and fix it; each passes 10 runs in a row.
- **Hygiene:** `.claude/worktrees/` goes into `.gitignore` (it is only in `.git/info/exclude`
  today). Done with this proposal, not by a builder.

### Left out, and why

- **"Live" while the list is still loading.** The chip shows the socket's state, and the socket
  is live; the header already says "Loading stocks". Showing "Connecting" while connected would
  make the chip lie, and tie it to the list. Closed as designed.
- **The chart's last-price label covering a price-scale label.** Lightweight Charts draws both
  on its canvas; the fix is to hide the label or fight the library, and no test can check it
  except pixels. Closed as a known limitation.
- **The other cosmetic nits** (two arrows on the change, a flat chart placeholder, "Try again"
  briefly showing the placeholder, the stats range lagging a row): harmless, and each needs a
  design call. Listed under known limitations in the README.
- **Test-only nits** (the flash test's fixed colours, `lazyChart.test.ts` using React internals,
  a fixed 20 ms wait): they do not change what a user or reviewer sees.
- **An origin check on the price socket, auth, rate limits, TLS, a Dockerfile.** The prices are
  public and need no cookies, so there is nothing to protect across sites; TLS and limits belong
  to the host. The README shows how to run each app on any Node host and any static host.
- **The README and the docs.** Written after this change, on the same branch, outside the build.

## Capabilities

### New Capabilities

- `deployment`: how each app is built, configured, started and stopped as its own deployment:
  the server's production build and start, the settings check, graceful shutdown, the web
  build's check of `VITE_API_URL`, and the two apps working across origins.

### Modified Capabilities

- `navigation`: a new requirement that a screen which fails to render shows an error screen
  instead of a blank page.
- `stock-list`: two new requirements: a phone card keeps its layout when prices arrive; the
  empty states' outline reaches 3:1.
- `stock-detail`: two new requirements: changing the range keeps the rest of the address as
  written; the TradingView credit is shown only with the chart.
- `price-history`: a new requirement: the not-found message names the stock, also for a symbol
  too long to exist. Added after the run report: "Range and symbol are checked" is qualified to
  hold for any request within the request size limit; its scenarios are unchanged.
- `stock-catalog` (added after the run report): "Cross-origin access", "REST errors use the
  documented shape" and "REST errors follow one order and name their cause" are qualified to hold
  for any request within the request size limit; their scenarios are unchanged.

Before the run report no existing requirement or scenario was reworded. After it, the user chose
to qualify the rules that a request over the request size limit breaks (the four requirements
above, and the matching sentences of `docs/api/rest.md`); no scenario is reworded.

## Impact

- **Server** (`apps/server`): `package.json` scripts, a build `tsconfig`, `src/index.ts`
  (settings, shutdown), `src/socket/` (closing sockets with 1001), `src/rest/routes.ts` (the
  long symbol).
- **Web** (`apps/web`): `vite.config.ts` (the `VITE_API_URL` check), a top-level boundary in
  `App.tsx`, `list/` (card width, empty state), `detail/` (range address, credit).
- **Tests** (`e2e/`, root `package.json`): `playwright.smoke.config.ts`, a small static file
  server, `e2e:smoke`; the e2e config keeps running the server from source.
- **Contract** (`docs/api`): additions only, protocol version 1 unchanged. `socket.md`: the
  server closes with 1001 when it shuts down. `README.md`'s settings table: the rules for `PORT`
  and `HOST`, one message for all problems, and the form of `VITE_API_URL`.
- **Packages**: none. The build uses the repo's TypeScript 7; the static server is plain Node.
- **Decisions**: a new note 0019 (server build, shutdown, the smoke test's shape).
- **Budget**: first download 188.2 KB of 200 KB; the boundary adds well under 1 KB.

## Decisions to confirm

1. **Build the server with `tsc`**, not a bundler (esbuild would be a new package) and not
   Node's own TypeScript stripping (still experimental in Node 22 and prints a warning).
2. **Shutdown: close sockets with 1001, wait up to 5 s, then exit.** Added to `socket.md`.
3. **The smoke test is its own command** (`pnpm e2e:smoke`), not part of `pnpm e2e`.
4. **One last-resort boundary around the screens**, keeping the list's and the chart's own.
5. **Leave the "Live" chip as it is** (see above).

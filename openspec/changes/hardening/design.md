# Design

## Context

- **Server start today.** `apps/server/package.json`: `dev` is `tsx watch src/index.ts`, `start`
  is `tsx src/index.ts`, and `tsx` is a dev dependency, so `start` fails after a production
  install. There is no `build`. The base `tsconfig` has `noEmit` and `allowImportingTsExtensions`,
  and the source imports with `.ts` extensions.
- **TypeScript 7 can emit this source.** Tried in a scratch folder: `tsc -p apps/server
  --noEmit false --rootDir src --outDir <dir> --rewriteRelativeImportExtensions` writes `.js`
  files whose imports end in `.js`. It also wrote the `*.test.ts` files, so the build must
  exclude them (and `socket/test-client.ts`, which only tests use).
- **Settings today.** `src/index.ts` parses `CORS_ORIGIN` and `STOCK_COUNT` in a try block and
  stops at the first error. `PORT` is `Number(process.env.PORT ?? 8080)`, so `abc` becomes `NaN`
  and fails later inside `listen` with a stack trace. `HOST` is not checked. Server tests start
  the real entry with `PORT=0` (`src/index.test.ts`), so 0 must stay valid.
- **Shutdown today.** `SIGINT` and `SIGTERM` call `app.close()`. `@fastify/websocket`'s default
  `preClose` closes every client with no close code (the browser sees 1005) and then closes the
  socket server; Fastify answers 503 to new requests while closing. Nothing bounds how long
  `close()` may take.
- **The web app and another origin.** `VITE_API_URL` already builds both the socket and the REST
  addresses (`market/address.ts`), and the server's `CORS_ORIGIN` already exists (0013). Nothing
  checks the value at build time, and no test runs the two apps on different origins: every
  Playwright project goes through Vite's proxy on one origin.
- **The e2e config** starts the server with `pnpm --filter @app/server start`, on 8180 and 8181,
  and the web app on 5180 (dev) and 5181 (preview). The developer's own servers are on 8080 and
  5173; hand checks used 8190 and 5190.
- **Error boundaries today.** `ListBoundary` (the list area) and `ChartBoundary` (the chart). A
  render error anywhere else (a screen's header, the stock page's title row, `NotFound`) unmounts
  the whole tree and leaves a blank page.
- **The small faults**, found in the code:
  - The empty states use shadcn's `Empty`, whose base classes are `border-dashed`, with the
    `line` colour `#E2E7EA`: 1.16:1 against the page.
  - The range tabs rebuild the query with `URLSearchParams.toString()`, which writes spaces as
    `+` and reorders nothing but re-encodes everything (`StockPage.tsx`, both the change of
    range and the removal of an unknown one).
  - "Chart by TradingView" sits outside the chart's `Suspense`, so it shows next to the
    placeholder while the chart's chunk downloads.
  - A path part over Fastify's `maxParamLength` (100) never matches the history route, so the
    not-found handler answers "No endpoint for GET …". The branch in `frameworkError` for
    `FST_ERR_MAX_PARAM_LENGTH` never runs.

## Goals / Non-Goals

**Goals:**
- `node apps/server/dist/index.js` runs with only `fastify`, `@fastify/websocket` and `zod`
  installed.
- A deploy that restarts the server costs the open pages one reconnect, not an error.
- One command proves the two builds work on two origins, without touching the ports of the
  developer's servers or of `pnpm e2e`.
- No change to the first download beyond the boundary (under 1 KB) and no new package.

**Non-Goals:**
- Containers, process managers, TLS, rate limits, auth, an origin check on the socket (see the
  proposal's "Left out").
- Changing how the web app reconnects: it already reconnects after any close but 4000.
- Logging beyond today's start line (and a shutdown line).

## Contract

Additions only; protocol version 1 is unchanged and no REST endpoint or socket message changes.

- `docs/api/socket.md`: when the server shuts down it closes every price socket with the
  standard close code **1001** (going away), reason `server shutting down`. Clients treat it like
  any other close but 4000: reconnect with the documented delays. A row in the limits table.
- `docs/api/README.md`, "Running each app on its own":
  - `PORT`: a whole number from 0 to 65535; 0 picks a free port.
  - `HOST`: any non-empty address to listen on, for example `0.0.0.0` in a container.
  - All four server settings are checked before the server starts; one message lists every
    unusable setting with its expected form; exit code 1.
  - `VITE_API_URL`: an absolute `http` or `https` address, optionally with a path, without a
    query or fragment; anything else stops the web build.
- The not-found message for a long symbol is not part of the contract: messages are free text,
  and `error-not-found.json` keeps its fields.
- Added after the run report: `docs/api/rest.md` "Request size limit" (a request line and headers
  over 16 KB get `431` before the server reads them, without the error body or CORS headers), and
  in `docs/api/socket.md` the 2 s wait after the 1001 close, after which a socket still open is
  dropped (a paragraph after the close codes, a row in the limits table).

## Packages

None, in any workspace. The server build uses `typescript` (root dev dependency, 7.0.2). The
smoke test's static file server is plain `node:http`. Socket tests use `ws`, already installed
with `@fastify/websocket` (its types are a dev dependency).

## Decisions

### 1. Build the server with `tsc`, keep the source imports as they are

`apps/server/tsconfig.build.json` extends the server's `tsconfig.json` with `noEmit: false`,
`rootDir: src`, `outDir: dist` and `rewriteRelativeImportExtensions: true`, and excludes
`**/*.test.ts` and `src/socket/test-client.ts`. Scripts: `build` = `tsc -p tsconfig.build.json`,
`start` = `node dist/index.js`, `dev` unchanged. `dist/` is already git-ignored.

- *esbuild or tsup*: one bundled file and faster builds, but a new package for a build that
  takes about a second.
- *Node's own type stripping* (`node src/index.ts`, unflagged in Node 22.18): no build at all,
  but still marked experimental in Node 22, prints a warning on every start, and would tie the
  server to erasable syntax only.

### 2. One settings module that reports every problem at once

`src/config.ts` reads the four settings and returns either the settings or a list of problems,
one line each: the name, the value received, the expected form. `index.ts` prints
`Invalid server settings:` followed by the lines, and exits 1 before anything listens. The
existing `parseCorsOrigin` and `parseStockCount` keep their messages and become two of the
checks. `PORT` accepts whole numbers 0 to 65535 written as plain digits only (`80.5`, `1e3`, `-1`,
` 80` and empty are refused); `HOST` must not be empty after trimming. A `listen` that fails
(port in use, an address the host does not have) prints one line, `Cannot listen on
<host>:<port>: <reason>`, and exits 1, instead of the stack trace it prints today.

### 3. Shutdown: our own `preClose`, a 2 s wait for the close, a 5 s cap

`registerPriceSocket` passes `@fastify/websocket` a `preClose` that closes every client with
`1001` and reason `server shutting down`, removes the upgrade listener and closes the socket
server, as the default does apart from the code. A client whose network vanished never answers
the close, and the socket server waits for every handshake, so 2 seconds after the 1001 close
the server terminates every socket still open (added after the run report: the review found a
non-answering client held the shutdown until the 5 s cap exited 1). `index.ts` runs one
shutdown for the first signal: log a line, `app.close()`, exit 0; a timer (`unref`ed) exits 1 after 5 seconds if close
has not finished. A second signal during shutdown is ignored, so a double Ctrl-C cannot exit 0
halfway. `onClose` already stops the simulator, and each connection already disposes its timers
on `close`.

- *Default `preClose`*: works, but the browser sees 1005 (no code), which says nothing.
- *Close with 1012 (service restart)*: closer to "restart", but a shutdown is not always one.
  Browsers and the web app treat both the same.
- *No 2 s wait, only the 5 s cap*: less code, but one vanished client turns every shutdown into
  exit 1 after 5 s, which a supervisor reads as a failure.

### 4. The long symbol: let the route see it

Raise Fastify's `maxParamLength` (to 1,000) so a long symbol reaches the history handler, which
already answers "No stock with the symbol …" for anything not in the universe. The
`FST_ERR_MAX_PARAM_LENGTH` branch stays: round 1 of the review found that a symbol over 1,000
characters still reaches it (and got `400`), so it now answers the same 404 message for a history
path. The alternative, matching the path again inside the not-found handler, would duplicate the
route.

This holds for every request the server can read. A request whose request line and headers are
over Node's `maxHeaderSize` (16 KB by default; a symbol of about 20,000 characters) is answered
`431` by the HTTP layer with Fastify's default body, before any handler runs. Decided after the
run report: document the limit in `docs/api/rest.md` ("Request size limit") and add no code for
it; no symbol of the documented format comes near it. The user then chose to qualify the rules
rather than add code: the sentences of `rest.md` and the requirements that say "every" or
"whatever its form" now hold for any request within the request size limit (MODIFIED
requirements in the `price-history` and `stock-catalog` deltas).

### 5. The web build checks `VITE_API_URL` in `vite.config.ts`

An exported `checkApiUrl(value)` (next to `proxyTarget`) returns the value or throws
`Invalid VITE_API_URL "<value>": it must be an http or https address such as
https://api.example.com`. The config reads it with `loadEnv(mode, cwd, 'VITE_')` so values from
`.env` files count too. Only `build` runs the check; the dev server keeps working with any value,
since its default goes through the proxy.

### 6. One last-resort boundary around the screens

`AppBoundary` (`src/screens/AppBoundary.tsx`), a small class component inside the `Router`,
around the `Switch`. It takes the current location and clears its error when the location
changes. The fallback is a screen in the style of `NotFound`: `ScreenHeading` "Something went
wrong", the text "This screen couldn't be shown. Reload the page, or go back to Markets.", a
primary "Reload page" button (`window.location.reload()`), and `GoToMarkets`; title "Something
went wrong – Mini Trading App". It logs the error with `console.error` and keeps nothing else.
The socket, the quote store and the watchlist live outside React, so they keep running.

- *A boundary outside the providers in `main.tsx`*: also catches provider errors, but its
  fallback could not use the router's link, and providers here do not render UI. Kept to one.
- *One boundary per route*: the same behaviour with more code; one keyed boundary does it.

### 7. The small faults

- **Card price width**: the phone card's price block gets a fixed width in `ch` with
  `tabular-nums` and `shrink-0`, wide enough for `$99,999.99`, so the name column's width no
  longer depends on the price text.
- **Empty state outline**: a new colour token `line-outline` = `#7D8A96` (3.53:1 on `surface`,
  3.29:1 on `paper`), used by the empty states' dashed border only. `docs/design.md`'s colour
  table gains the row (done with this proposal).
- **Range address**: a small `withParam(search, name, value | null)` that edits the raw query
  string: it replaces or removes the first `range=` part (and drops repeated ones), appends one
  when missing, and copies every other part byte for byte. Used for both the change and the
  removal.
- **Credit**: rendered inside the chart's `Suspense`, together with the chart, so it appears
  when the chart's code has loaded, and with nothing in the error states.

### 8. The smoke test is its own Playwright config

`e2e/playwright.smoke.config.ts`, project `smoke`, specs in `e2e/smoke/`, script
`pnpm e2e:smoke`. Ports 8280 (server), 5280 and 5281 (the same web build on two origins).
- A global setup builds the server (`pnpm --filter @app/server build`) and the web app with
  `VITE_API_URL=http://127.0.0.1:8280` into its own folder (`test-results/smoke-web`), so it
  never overwrites `apps/web/dist`, which the perf project builds without `VITE_API_URL`.
- `e2e/smoke/static-server.mjs` serves that folder on 5280 and 5281 like a static host:
  files by path, `index.html` for any other path, no proxy.
- The spec starts and stops the built server itself (`node apps/server/dist/index.js` with
  `CORS_ORIGIN=http://127.0.0.1:5280`), so one test can send it `SIGTERM`, check the exit code,
  and start it again to watch the page reconnect.
- `pnpm e2e` keeps running the server from source (`tsx src/index.ts`), so it needs no build.

Why not in `pnpm e2e`: Playwright starts every web server of a config for any project, so the
two extra builds would slow every e2e run. The cost is one more command to remember; the README
and the evaluate loop's test review name it.

## Risks / Trade-offs

- [`tsc` emit in TypeScript 7 is newer than in 5.x] → The smoke test runs the emitted files for
  real, and the build is checked by a test that imports nothing outside the runtime packages.
- [The 2 s wait drops a client whose close is only slow, not lost] → It is dropped without
  seeing the 1001 and reconnects as after any network loss; 2 s is far above a close handshake
  on a working network.
- [The 5 s cap could still cut a shutdown that hangs elsewhere] → The process exits 1 so a
  supervisor sees it; clients reconnect either way.
- [Raising `maxParamLength` lets longer path parts reach handlers] → Only the history route has
  a parameter, it answers 404 for any unknown symbol, and Node limits the URL length anyway.
- [Node's header limit answers an oversized request with `431` and Fastify's default body, no
  `code` and no CORS headers] → Documented in `rest.md`; clients already go by the status and
  must not depend on an error body.
- [A dashed border at 3:1 is heavier] → It is used only in the two empty states, where the
  border is the only shape on an otherwise empty card.
- [`pnpm e2e:smoke` is outside `pnpm e2e`] → The README lists it with the other test commands,
  and test-reviewer runs it in this change's review.

## Migration Plan

Nothing to migrate: no stored data or message changes. A host that ran `pnpm --filter
@app/server start` from source now runs `build` first; `dev` is unchanged. Rollback is reverting
the change.

## Testing

- **Server (Vitest)**: settings (each bad value, several at once, defaults, `PORT=0`) through
  the real entry with `tsx`, as `index.test.ts` does; shutdown through a real process: two `ws`
  clients see close code 1001, the process exits 0, a socket opened during shutdown is refused;
  `SIGINT` with no clients; the build output imports only runtime packages and holds no test
  file; the long symbol's message.
- **Web (Vitest)**: `checkApiUrl`; `AppBoundary` (fallback, title, reset on a new location,
  inner boundaries still win); `withParam`; the credit with a suspended chart.
- **Playwright**: card name width and empty-state contrast at both sizes; the range address;
  the credit with a delayed chart chunk; the smoke spec for every scenario of "The apps work on
  separate origins" and "The web app moves to the next server run".
- **Flaky tests**: the server's "expected snapshot" test and the phone `@ui` loading screenshot:
  find the cause, fix it, run each 10 times in a row.
- **Budgets**: `pnpm e2e:perf` (first download, frame work) still within target.

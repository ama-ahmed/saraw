# 0019. Build the server with tsc, shut down with 1001, smoke-test two origins

Status: accepted · Date: 2026-12-17 · Builds on 0011 (the apps are deployed separately)

## Context
0011 promises that the two apps deploy on their own, but nothing proved it. The server's `start`
was `tsx src/index.ts`, and `tsx` is a dev dependency, so a production install could not start
it. The source imports with `.ts` extensions and the base `tsconfig` has `noEmit`. On
`SIGTERM` the default `preClose` of `@fastify/websocket` closed every socket with no close code
(the browser sees 1005), and nothing bounded how long the close could take. Every Playwright
project ran both apps on one origin through Vite's proxy, so nothing tested `VITE_API_URL` and
`CORS_ORIGIN` together. No new package was wanted (design, "Packages").

## Options
- Build: A. `tsc` with `rewriteRelativeImportExtensions`, from a `tsconfig.build.json` that
  excludes the tests. B. esbuild or tsup: one bundled file. C. Node's own type stripping
  (`node src/index.ts`), no build.
- Shutdown: A. Our own `preClose` closing every socket with 1001 (going away), reason
  `server shutting down`, dropping every socket still open 2 s after that close, and a 5 s cap
  that exits 1. B. The plugin's default close. C. Close with 1012 (service restart). D. A
  without the 2 s drop, only the cap.
- Smoke test: A. Its own Playwright config and command, `pnpm e2e:smoke`, on ports 8280 (server),
  5280 and 5281 (web): the built server under `node`, the built web app served as static files
  with an `index.html` fallback and no proxy. B. A project inside `pnpm e2e`.

## Decision
Build A, shutdown A, smoke test A. `start` runs `node dist/index.js`; `dev` keeps `tsx watch`,
and `pnpm e2e` keeps running the server from source.

## Trade-offs
| | Chosen | What we give up |
|---|---|---|
| `tsc` build | The compiler the repo already has (TypeScript 7.0.2); the source keeps its `.ts` imports; the output is one `.js` file per source file, easy to read | A build step before `start`; a folder of files rather than one bundle; emit in TypeScript 7 is newer than in 5.x |
| Not esbuild or tsup | No new package | A single file and a faster build, for a build that takes about a second |
| Not Node's type stripping | No warning on start; any TypeScript syntax stays allowed | No build at all. In Node 22 it is still experimental, prints a warning on every start and allows erasable syntax only |
| 1001, a 2 s drop and a 5 s cap | The close says why; a client that never answers the close (its network gone) is dropped after 2 s, so the shutdown still exits 0; the cap stops anything else that hangs, and exit 1 tells a supervisor it was cut short | Our own `preClose` (a few lines copied from the default) and a timer. A client whose close is only slow is dropped without the 1001 and reconnects as after a network loss |
| Not the cap alone (D) | | Less code, but one vanished client made every shutdown wait 5 s and exit 1, found in the review after the build |
| Not the default close | | Nothing in code: the browser sees 1005, which says nothing |
| Not 1012 | | "Restart" is closer for a deploy, but a shutdown is not always one. Browsers and the web app treat 1001 and 1012 the same |
| Smoke test on its own | `pnpm e2e` stays as fast as before; the smoke test has its own ports and never touches 5173, 8080 or the e2e ports | One more command to remember and run. Playwright starts every web server of a config for any project, so inside `pnpm e2e` every run would build both apps once more |

The web app needs no change for 1001: it already reconnects after any close but 4000
(`docs/api/socket.md`, "After a disconnect").

## When to revisit
- Node's type stripping becomes stable and silent in the Node version we require: drop the build.
- The server needs one file to deploy (a serverless host, a size limit): a bundler.
- A host sends a different signal or needs a longer drain: change the 2 s wait and the cap, not
  the close code.
- The smoke test gets fast enough (a cached build) to run on every e2e run: merge it.

## Evidence
- 2026-12-17, in a scratch folder: TypeScript 7.0.2's `tsc -p apps/server --noEmit false
  --rootDir src --rewriteRelativeImportExtensions` (with an `--outDir`) wrote `.js` files whose
  relative imports end in `.js`. It also wrote the `*.test.ts` files, hence the exclusions of
  `**/*.test.ts` and `src/socket/test-client.ts`.
- Smoke results, final build (2026-12-18): `pnpm e2e:smoke` passed 6 of 6 in 7.2 s, with the
  built server under `node` on 8280 and the built web app as plain files on 5280 and 5281:
  the list, Live and moving prices across origins; a deep link to `/stocks/AAPL?range=1W`
  drawing its chart; the origin 5281 refused; a page reconnecting after the server restarts;
  and the root build command writing both apps. The two cross-origin tests passed 20 of 20.
- Shutdown, `apps/server/src/process.test.ts` on the real entry: two subscribed clients get
  1001 and `server shutting down`, and the process exits 0; a client that never answers the
  close is dropped and the process still exits 0 within 5 s; a socket opened during the
  shutdown gets `503` while the process is alive. 10 of 10 runs.
- After the run report: a client that never answers the 1001 close held the shutdown open until
  the 5 s cap exited 1, which is why A drops sockets still open 2 s after the close. A symbol
  of about 20,000 characters is answered `431` by Node's HTTP layer (its 16 KB `maxHeaderSize`
  for the request line and headers) before Fastify sees it; documented in `docs/api/rest.md`,
  no code added.

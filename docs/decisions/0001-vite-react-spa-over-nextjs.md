# 0001. Build the web app as a Vite + React SPA, not Next.js

Status: accepted · Date: 2026-12-17

## Context
The app is a real-time dashboard: a live price list, a detail page and a watchlist. Its core
is a client-side WebSocket stream. There is no public, search-indexed content.

## Options
- A. Next.js (App Router, server components).
- B. Vite + React 19 + TypeScript single-page app, with a separate Node backend.

## Decision
B.

## Trade-offs
| | A. Next.js | B. Vite SPA |
|---|---|---|
| SEO, server-rendered first paint | Strong | None; a fast REST snapshot plus skeletons instead |
| Hosting the price socket | Not on serverless hosting; a separate server is needed anyway | Separate Node server by design |
| Complexity | Server/client component boundaries, hydration with live prices | One runtime model in the browser |
| Dev speed and reviewer setup | Heavier | `pnpm dev`, starts in seconds |

What we give up: Next.js would be the better choice for a public, SEO-facing platform, such
as server-rendered stock pages that search engines index. That is not this take-home.

## When to revisit
If the product needs public, indexable pages. The written contract (`docs/api`) and the
data layer do not depend on the framework, so moving the web app stays contained.

# 0015. Route with wouter, plus a small layer for scroll, list state and focus

Status: accepted · Date: 2026-12-17

## Context
Feature 3 adds the first second screen: a stock page at `/stocks/{symbol}`. Deep links, reloads
and the Back button must work, and Back should return to the list where you left it (search,
sort, scroll). The app had no router. The first JavaScript download was 176 KB gzipped of a
200 KB budget, so 24 KB is left for this feature, the watchlist and hardening together. The app
has two screens plus a "Page not found"; the watchlist may add a third.

## Options
- A. React Router (declarative mode).
- B. TanStack Router.
- C. wouter.
- D. A hand-rolled router: `useSyncExternalStore` over `history` and `popstate`, a path matcher
  and a link component.

## Decision
C, with our own layer in `apps/web/src/routing/` for what wouter leaves out: history entry keys,
scroll and list state saved per entry and restored on Back, focus on the new screen's heading,
the upper-case symbol redirect, and the stock page's back link.

## Trade-offs
| | A. React Router | B. TanStack Router | C. wouter | D. Hand-rolled |
|---|---|---|---|---|
| Size, whole package gzipped (bundlejs, 2026-12-17) | 73 KB (v8.5) | 36 KB (v1.171) | 5.8 KB (v3.13) | about 1 KB |
| Share of the 24 KB headroom | Too much, even tree-shaken | Most of it | A small part | Almost none |
| Links (modifier keys, middle click, `href`) | Built in | Built in | Built in | Ours to write and test |
| Typed routes and search params | Partly | Yes, its strength | No | No |
| Scroll restoration | Data mode only | Built in | No: our layer | Our layer |
| Familiar to reviewers | Most | Growing | Known, small API | Needs reading |

What we give up: typed routes and search-param validation (B), and the scroll restoration that
A and B ship. We write about a hundred lines for entry keys, scroll and focus, and test them.
With two or three screens and two search parameters (`range` on the stock page, `view` on
Markets since the watchlist, 0018), typed routes would buy little.

Added with the watchlist (2026-12-17): Markets reads `?view=watchlist` the way the stock page
reads `?range=`: a setting inside the screen, written with `replace`, an unusable value removed.
The watchlist is a view of Markets, not a third screen (0018).

Revisited 2026-12-18 (0022, change `markets-dashboard`): the scroll position kept for Back is
the table box's `scrollTop` on desktop, where only the table scrolls, and still `scrollY` on a
phone. The sector filter is kept with search and sort, outside the address.

## When to revisit
More screens with nested layouts, loaders or many search parameters: TanStack Router. Server
rendering (see 0001): React Router's framework mode.

## Evidence
- Sizes from bundlejs (esbuild, minified, gzipped, whole package), 2026-12-17.
- Measured in the build (`e2e/perf/size.spec.ts`, 2026-12-17): the first download went from
  176.1 KB to 185.7 KB gzipped (185,669 B of the 200 KB budget). The 9.6 KB holds wouter, our
  routing layer, the stock page without its chart, and the shadcn tabs; wouter is at most its
  5.8 KB package size of that.

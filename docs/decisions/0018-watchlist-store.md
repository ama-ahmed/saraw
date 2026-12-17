# 0018. Keep the watchlist in a small store over localStorage, shown as a view of Markets

Status: accepted · Date: 2026-12-17 · Builds on 0008 (the watchlist lives in the browser)

## Context
Feature 4 adds a watchlist. 0008 already put it in `localStorage`: user data, never expiring,
no accounts on the server. Four questions were left: how React reads it without re-rendering a
list of up to 5,000 rows, how stored data is versioned and trusted, what happens to a saved
stock the server no longer lists (the universe changes with `STOCK_COUNT`), and where the
Watchlist view lives in the address (0015 routes with wouter; Markets is at `/`). The first
download was 185.7 KB gzipped of 200 KB.

## Options
- Store: A. React state in a context. B. A store outside React read with
  `useSyncExternalStore`, with listeners per symbol (like the quote store). C. zustand or jotai.
- Format: A. One fixed key with a `version` field inside. B. A versioned key
  (`mini-trading-app:watchlist:v1`) holding `{"symbols": [...]}`. C. IndexedDB.
- Saved stocks missing from the list: A. Delete them when the list arrives. B. Hide them, keep
  them saved. C. Show them as "no longer available" rows.
- The view: A. A `/watchlist` path. B. `/?view=watchlist`, replacing the history entry. C. State
  only.

## Decision
Store B, format B, missing stocks B, view B. Every value read from storage (at start and from
another tab's `storage` event) goes through `JSON.parse` and a zod shape, and each entry through
the symbol pattern; anything unusable gives an empty watchlist. If storage throws, the
watchlist works in memory and the Watchlist view says so in one muted line.

## Trade-offs
| | Chosen | What we give up |
|---|---|---|
| Store outside React, per-symbol listeners | A toggle renders one star and the count; Markets subscribes to the whole watchlist only in the Watchlist view | About 60 lines of our own code and its tests, instead of a library everyone knows (C) or the simplest React code (A, which re-renders every consumer, the list included) |
| Versioned key | A reader never sees another version's shape; an old build cannot overwrite a newer format | A future format must read `v1` once to migrate; old keys stay behind |
| Synchronous `localStorage` | Stars are right on the first frame after a reload; no flicker | Writes block for a moment, once per press (never per tick); no IndexedDB-sized storage, which a list of symbols does not need |
| Hide and keep missing stocks | A server restarted with fewer stocks does not erase the watchlist; a cached list cannot decide, as on the stock page | Hidden symbols stay in storage, invisible and impossible to remove until the list has them again |
| `?view=watchlist`, replace | Reload and a shared link keep the view; Back returns to it; a switch adds no history entry and moves no focus | The Watchlist is not a screen of its own: its title and heading stay "Markets" |

## When to revisit
- Accounts or more than one device: the watchlist moves to the server, behind a REST endpoint
  written in `docs/api` first, and this store becomes a cache of it.
- A watchlist the user orders by hand, or several lists: the stored shape changes (`v2`).
- If the stock universe shrinks for good, add a way to see and remove hidden symbols.

## Evidence
- 0014 and the quote store: per-symbol `useSyncExternalStore` keeps a tick to the cells that
  changed; the same shape keeps a toggle to one star.
- First JavaScript download after this change (`e2e/perf/size.spec.ts`, 2026-12-17): 188.2 KB
  gzipped (188,180 B), from 185.7 KB: the store, the star, the switch, the empty state and the
  announcer add about 2.5 KB; no package was added.
- Stress run on the same build (`e2e/perf/stress.spec.ts`, star column in every row): frame work
  p95 4.0 to 4.7 ms, 0 long animation frames, 54 messages a second.

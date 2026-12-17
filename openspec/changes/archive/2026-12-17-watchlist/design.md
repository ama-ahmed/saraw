# Design

## Context

- Web only. Markets (`apps/web/src/screens/Markets.tsx`) holds search and sort in state, builds
  the rows with `buildIndex` and `selectStocks` (`list/order.ts`), and renders `StockList`: a
  virtualized table (desktop) or cards (phone), rows memoized by symbol, price cells reading the
  quote store, subscriptions owned by the list (`useSubscriptionWindow`, 0014).
- Each row's link is stretched over the whole row with an `::after` box (`ROW_LINK` in
  `list/StockList.tsx`), so a star in the row has to sit above that box and outside the link.
- Routing (0015): wouter with our layer in `routing/`. `navigate(to, { replace: true })` keeps the
  entry's key, so the saved search, sort and scroll stay with it. The stock page's range is read
  from the query with `readRange` and written with `replace`; Markets has no query yet. The
  back link goes `history.back()` when the stock was opened from Markets (`from === '/'`, the
  path only), so it returns to `/?view=watchlist` as well.
- The stock page's title row keeps an empty 40 x 40 px slot (`data-slot="watchlist-slot"`).
- Already in the bundle: zod (the socket decoder), lucide-react, shadcn `Tabs` (range tabs).
  `localStorage` is used only by React Query's persister for the stock list; the stats toggle
  uses `sessionStorage` with try/catch.
- Test hooks: `probeRender(component, key)` counts renders; `testing/harness.tsx` renders with a
  fake socket.
- First JavaScript: 185.7 KB gzipped of 200 KB.

## Goals / Non-Goals

**Goals:**
- A star toggle costs one star render and one count render in the All view: no render of
  Markets, `StockList` or rows.
- The first download grows by about 2 KB at most.
- Every scenario in `specs/` checkable by a unit, component or Playwright test.

**Non-Goals:**
- A server-side watchlist, accounts or sync between browsers (0008: user data in the browser).
- Ordering the watchlist by hand, groups of watchlists, alerts.
- Any change to price subscriptions beyond what the list already does: the watchlist is a view
  of the list, not a second subscriber (0002's reference counting stays available for later).
- The Session 4 follow-ups: none touches this code, so they stay for feature 5.

## Contract

None. No REST endpoint, socket message or field is added or changed, and the server sends and
accepts the same as before; protocol version 1 is untouched. The watchlist lives only in the
browser's `localStorage`. The Watchlist view uses `GET /api/stocks` and `subscribe` /
`unsubscribe` as documented: it subscribes only shown rows, never hidden saved symbols, and
stays within 1,000 symbols per connection. `SYMBOL_PATTERN` matches the documented symbol
format, and the 5,000-stock universe (`STOCK_COUNT`) is already in `rest.md`.

## Packages

None, in any workspace (web, server, root). `apps/web` already depends on zod, lucide-react
(which exports `StarIcon`) and `@base-ui/react`, which the shadcn `Tabs` in
`apps/web/src/components/ui/tabs.tsx` is built on.

## Decisions

### 1. A small store outside React, one per app

`apps/web/src/watchlist/store.ts`: a class created once in `main.tsx` and given to React through
a `WatchlistProvider` context (as `MarketProvider` does), so tests make their own.

- State: the saved symbols as a stable array in the order added (a new array on every change)
  and a `Set` for lookups. Symbols the list does not hold stay in it (decision 4).
- Listeners per symbol (like the quote store) plus listeners for "anything changed".
- Hooks:
  - `useIsWatched(symbol)`: `useSyncExternalStore` on that symbol's listeners, returning a
    boolean. Used by each star.
  - `useWatchlistSymbols(enabled)`: the whole array. Markets calls it with `enabled` only in the
    Watchlist view; disabled, it subscribes to nothing and returns a constant empty array, so
    Markets never renders for a toggle in the All view.
  - `useWatchlistPersistence()`: `'saved'` or `'memory'`.
  - `useToggleWatch()`: toggles and announces (decision 6).
- Alternatives: React state in a context (every consumer renders on each toggle, the list
  included); zustand or jotai (a package for 60 lines of code we can test directly). The quote
  store already shows the pattern.

### 2. Storage: a versioned key, checked on read, never trusted

- Key `mini-trading-app:watchlist:v1`, value `{"symbols":["AAPL","MSFT"]}`. A later format gets
  a new key (`:v2`) and reads `v1` once to migrate; `v1` readers never look at other keys.
- Read once when the store is created, and again on a `storage` event. The reader:
  `JSON.parse` in try/catch, then a zod schema `{ symbols: unknown[] }` (unknown fields allowed),
  then each entry kept only if it is a string matching the symbol pattern the web app already
  checks quotes with (`SYMBOL_PATTERN` in `market/protocol/schemas.ts`), duplicates dropped.
  Anything else gives an empty list.
- Written synchronously on every change (`JSON.stringify` of at most a few thousand symbols).
- Getting `window.localStorage` itself can throw (blocked site data), so `main.tsx` passes a
  storage or `null`, the same way it does for the persister. Any throw on read, or on the latest
  write (`QuotaExceededError`), sets persistence to `'memory'`; a later successful write sets it
  back to `'saved'`. The store keeps working from memory either way.
- Alternatives: a version field inside one fixed key (old readers would overwrite newer data
  with their own shape); IndexedDB (async reads would make the stars flicker on load, and it is
  more code for a list of strings).

### 3. Other tabs: the `storage` event

The store listens to `window`'s `storage` event from its constructor (not from an effect, so
StrictMode cannot add it twice) and has a `dispose()` for tests. On an event whose key is ours,
or `null` (storage cleared), it parses `event.newValue` with the same reader, compares the old
and new sets, and notifies only the symbols that changed and the "anything changed" listeners.
Changes from other tabs are not announced. Events never fire in the tab that wrote, so there is
no loop.

### 4. Saved stocks the list does not hold: hide, keep

Rows of the Watchlist view are `selectStocks(index, sort, search)` filtered by the saved set,
so only stocks of the current list can show. The count is the number of saved symbols the
current list holds: a small `WatchlistCount` leaf reads `useStocks()` (a stable array from React
Query) and `useWatchlistSymbols(true)`, memoizing the list's symbols as a `Set`. While no list
is known, the count is empty. Toggling writes the whole saved array, hidden symbols included.

Alternatives: drop unknown symbols when the server's list arrives (a server started with fewer
stocks would erase the user's watchlist; a cached list must not decide, as on the stock page),
or show them as "no longer available" rows (a second row type and its own states for a case that
needs a developer to change `STOCK_COUNT`).

### 5. The view: `?view=watchlist`, replacing the entry

- `readView(search)` in Markets, in the style of `readRange`: `view=watchlist` once gives the
  Watchlist view; none gives All; anything else gives All and is removed from the address with
  `replace`.
- The switch is shadcn `Tabs` styled like `RangeTabs` ("All", "Watchlist" plus `WatchlistCount`),
  `aria-label="Stocks to show"`, `activateOnFocus`, 40 px high on phone. Picking a view navigates
  with `replace: true` to `/?view=watchlist` or `/`, keeping other query parameters.
- Search and sort stay in Markets' state, so they survive a switch; Back restores them with the
  scroll from the entry, and the view from the address.
- Header subtitle in the Watchlist view: `3 stocks in your watchlist`, `1 stock in your
  watchlist`, `1 of 3 stocks in your watchlist` while searching. The page title and the `<h1>`
  stay "Markets": it is the same screen.
- Content order in the Watchlist view: loading and error as in All; then the empty watchlist
  when no saved stock is in the list (even with search text, and then the subtitle is `0 stocks
  in your watchlist`); then "No stocks match" when the search finds none; else the list. The storage note (a muted `<p>`, 13/18) sits under the
  switch, only in the Watchlist view, only when persistence is `'memory'`.
- Subscriptions need nothing new: `StockList` gets the filtered rows and `useSubscriptionWindow`
  windows them as before.
- Alternatives: a `/watchlist` path (a new screen: a history entry, a focus move to the heading
  and a scroll reset on every switch, and a second set of saved view state for what is a filter);
  state only (lost on reload and on a shared link).

### 6. The star and the announcement

- `WatchStar({ symbol })` in `apps/web/src/watchlist/`, memoized: a `<button type="button">`
  40 x 40 px, `aria-pressed`, `aria-label="Watch {SYMBOL}"`, lucide `StarIcon` (`aria-hidden`)
  filled with `accent` when on, outlined in `ink-muted` when off; `data-watch-star={symbol}` for
  focus moves and tests; `probeRender('WatchStar', symbol)`. `relative z-[1]` keeps it above the
  row link's `::after` and under the sticky header (`z-10`).
- Placement: desktop, a last `<td>` in a 56 px `<col>` with a header cell holding a visually
  hidden "Watchlist" (spacer rows get `colSpan={6}`); phone, after the price block at the end of
  the card; stock page, in the slot when the stock is known, the empty slot otherwise.
- Announcer: one visually hidden `role="status"` (polite) element rendered once in `App`, outside
  the `Switch`, so it exists before any message and survives navigation. `announce(text)` clears
  the text and sets it on the next frame, so pressing the same star twice is announced twice.
- `useToggleWatch()` returns `(symbol) => void`: toggles in the store, then announces "{SYMBOL}
  added to your watchlist." or "{SYMBOL} removed from your watchlist.".
- Alternatives: an accessible name that flips between "Add" and "Remove" (with `aria-pressed`
  it states the state twice, and the two can disagree); the shadcn `Toggle` (Base UI's
  `Toggle` adds a component and props for a plain pressed button).

### 7. Focus after removing a row in the Watchlist view

When a star is pressed in the Watchlist view while it has focus and the stock is being removed,
the star records the request (symbol and its index in the shown rows) in a ref provided by
Markets. Markets, in a layout effect on the new rows, focuses the star of the row now at that
index, or at the index before it, through `[data-watch-star=...]`; with no rows left, the empty
state's "Show all stocks" button (by ref) when the watchlist is empty, or "No stocks match"'s
"Clear search" button (by ref) when only the search hides the rest (added at the run report). Rows next to a focused one are always rendered (the
virtualizer's overscan), so the target exists.

Alternative: keep removed rows until the view changes (no focus move, no rows moving under the
pointer, but the count and rows disagree, and search would drop them anyway).

## Risks / Trade-offs

- [A row disappears under the pointer in the Watchlist view; a fast double click could hit the
  next row's star] → Accepted (proposal decision 3); the live region says what was removed, and
  pressing the star of a stock in All puts it back.
- [A second live region: `docs/design.md` said the connection chip was the only one] → It speaks
  only after the user presses a star; `docs/design.md` is updated in this change.
- [Hidden symbols stay in storage forever] → A few bytes each; they come back with the list. To
  revisit if the stock universe ever shrinks for good.
- [The star adds a tab stop to every row] → Same as any list with row actions; the row link and
  the star are the only two per row.
- [`localStorage` writes are synchronous] → One small string per user press, never per tick.
- [Per-row store subscriptions while scrolling 5,000 rows] → One `Set` add and delete per row
  mounted or unmounted, as for price cells; the stress spec must still pass.
- [Bundle] → No new package; the size spec checks the 200 KB budget.

## Migration Plan

None: a new key, no older watchlist. Removing the feature leaves an unused key behind.

## Testing

- Store (Vitest, a Map-backed fake `Storage`, throwing fakes, `StorageEvent` dispatched on
  `window`): every scenario of "The watchlist is saved", "Saved data is checked", "Works without
  storage" and "Other tabs follow".
- Components (happy-dom, the existing harness): stars in rows and cards, the stock page star and
  slot, the switch and the address, search and sort in the view, the empty state, focus after
  removal, the hidden-and-kept rule, the announcement, and the render-scope check with
  `probeRender` (a toggle renders `WatchStar` for that symbol and `WatchlistCount`, nothing in
  `StockList`, `StockRow`, `PriceValue`).
- Playwright against the real apps: list and stock page stars, a reload, the view and its
  address, Back, the empty state, cross-tab sync with two pages of one context, storage blocked
  and full (init scripts), subscriptions on switching (socket frames), phone tap areas, `@ui`
  screenshots with axe for the Watchlist view, the empty watchlist and the stock page with its
  star at both sizes, and the existing `@perf` specs (size and stress).

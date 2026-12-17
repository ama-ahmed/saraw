# Proposal

## Why

The brief's third part: a watchlist, so you can keep the stocks you follow apart from the
whole market and find them again on your next visit. The app already has the list, the stock
page (with an empty slot for the star) and routing. The watchlist was decided earlier to live in
the browser's local storage (0008), so this change is web-only.

## What Changes

- **Web (`apps/web`) only.** No server change, no socket or REST change, protocol version 1
  untouched.
- **A watchlist store outside React.** One small store holds the saved symbols, read with
  `useSyncExternalStore`:
  - a per-symbol hook (`useIsWatched(symbol)`), so toggling one star re-renders that star and the
    count, never the list or other rows;
  - saved in `localStorage` under a versioned key, `mini-trading-app:watchlist:v1`, as
    `{"symbols":["AAPL","MSFT"]}`. What is read back is checked with zod: unreadable or unknown
    data gives an empty watchlist, invalid entries are dropped, nothing crashes;
  - if storage throws (blocked, or full), the watchlist keeps working in memory and the
    watchlist view says so in one muted line;
  - other tabs follow through the `storage` event.
- **Stars.** A star button at the end of every desktop row and phone card, and in the stock
  page's title row (the slot feature 3 kept). A real button with `aria-pressed`, named "Watch
  AAPL", 40 px touch target on phone; a short polite message ("AAPL added to your watchlist.")
  after each toggle. Filled in the accent color when on, outlined when off.
- **The watchlist view on Markets.** An "All / Watchlist" switch (shadcn `Tabs`, like the range
  tabs) with the watchlist's count. It is kept in the address as `/?view=watchlist`, replacing
  the history entry, so reload and Back keep it. Search, sort, Back's scroll restore and the
  list's own subscriptions (0014: visible rows only) work the same inside it. An empty state
  says how to add stocks, with a "Show all stocks" button.
- **Removing from the watchlist view** takes the row out at once; focus moves to the star of the
  row that takes its place (or the one above, or the empty state's button), so keyboard users
  are not dropped to the top of the page.
- **Saved stocks the server no longer lists** (for example after a `STOCK_COUNT` change) are
  hidden and not counted, but kept in storage, so they come back if the list holds them again.
- `docs/design.md` gets a watchlist section (in this proposal).
- **Tests**: store unit tests (corrupt data, another version, storage throwing, cross-tab
  sync, re-render scope), component tests, and Playwright: star from the list and from the stock
  page, kept after a reload, the watchlist view and its empty state, cross-tab sync with two
  pages, `@ui` screenshots with axe at both sizes, and the perf and size specs still within
  budget.

## Capabilities

### New Capabilities

- `watchlist`: the user's saved stocks in the web app: the stars, the store and its storage
  rules (versioned key, checks, no storage, other tabs), the watchlist view with its count,
  empty state and address, stale symbols, accessibility, and staying within the first-download
  budget.

### Modified Capabilities

- `stock-list`: "Desktop table and phone cards" gains the star column and the star on each card,
  and the phone touch-target scenario lists the star and the view switch.
- `navigation`: "Back and Forward" names the list's view as a setting that replaces the history
  entry, like the chart's range.

## Impact

- **Code**: `apps/web/src/watchlist/` (new: store, hooks, star button, view switch, announcer),
  `apps/web/src/list/` (star cell and card), `apps/web/src/screens/Markets.tsx` (view, empty
  state, note), `apps/web/src/detail/StockPage.tsx` (the star in the slot), `main.tsx` (provider);
  `e2e/`.
- **Contract**: none. contract-agent confirms it in `design.md`.
- **Packages**: none. zod, lucide-react (the star icon) and shadcn `Tabs` are already installed.
- **Decisions**: a new note 0018 (store, stale symbols, view in the address); 0015 updated for
  `?view=`.
- **Session 4 follow-ups**: none touches this code (they are in the chart, the server and
  `StockPage`'s range handling), so all stay for feature 5.
- **Budget**: first download 185.7 KB of 200 KB gzipped; this change should add about 2 KB.

## Decisions to confirm

1. **View in the address as `/?view=watchlist`**, replacing the entry like `?range=`. Not a
   `/watchlist` path: that would be a new screen, with a history entry and a focus move on every
   switch, for what is a filter of the same list. Not state only: then a reload loses it.
2. **Saved stocks missing from the list: hide and keep.** Pruning them would lose your
   watchlist when the server restarts with fewer stocks; showing them as "no longer available"
   rows needs a row type for one rare case.
3. **Removing in the watchlist view is immediate**, with focus moved as above. The alternative,
   keeping the row with an empty star until you leave the view, avoids rows moving under the
   pointer but makes the count and the rows disagree.
4. **The star's accessible name stays "Watch AAPL"** and `aria-pressed` carries the state. A
   name that flips between "Add" and "Remove" plus `aria-pressed` would say the state twice and
   contradict it.
5. **No storage, no error**: the watchlist works in memory for the visit, with one muted line in
   the watchlist view, not a banner.

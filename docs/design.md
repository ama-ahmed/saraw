# Design

The look and the rules for every screen of the Mini Trading App. Feature 2 (the live stock list)
is the first screen and sets the rules; the stock page (feature 3, [below](#stock-page-feature-3))
and the watchlist (feature 4, [below](#watchlist-feature-4)) follow them.

- Mockup: [design/mockup.html](design/mockup.html) (open in a browser; `?state=` picks a state:
  `live`, `loading`, `empty`, `error`, `reconnecting`, `offline`, `outdated`). Phone views side
  by side: [design/phone-board.html](design/phone-board.html). Both predate the live controls
  (feature 6); where they differ from the [toolbar](#the-toolbar-live-controls) below, this
  document wins.
- Screenshots: [design/screens/](design/screens/).

## Who it is for, and the job

People who invest from their phone and sometimes from a laptop: they want to see how their
stocks are doing at a glance and find one quickly. The screen's job is **scan, then find**:
a calm list where the numbers are easy to read and the live movement is visible without being
noisy. A second audience is the reviewer of this take-home, who wants to push the list hard
(up to 20,000 rows, 60 updates a second) and see that it holds up: the live controls (stock
count, pause, rows per tick, updates per second), the stats readout and the breadth pills are
for them.

## Tone

Taken from Sarwa's public website, for tone only (no logo, name, colors or other brand assets):
short plain sentences, the reader addressed as "you", numbers stated plainly, risk and errors
said directly. In this app:

- Sentence case everywhere. No all-caps labels, no exclamation marks.
- Say what happened and what to do: "Couldn't load the stock list. The server didn't answer.
  Check that it's running, then try again." Errors do not apologize.
- Name things the way an investor would: "Updates per second", not "tick rate";
  "Simulated prices", not "mock data".

## Principles

1. **The numbers are the content.** Prices are the heaviest text on the screen, always in
   tabular figures, right-aligned, so a column can be read top to bottom.
2. **Color is never the only signal.** Up and down carry a sign and an icon as well as color;
   connection states carry a word as well as a dot.
3. **One place for color: the letter avatars.** Each sector has its own soft tint, which gives
   the list rhythm. Everything else is ink on white, with green and red reserved for change.
4. **Movement only where something changed.** The price flash is the only motion that is not
   started by the user, and it stops for reduced motion, while disconnected and during fast
   scrolling.
5. **Never a blank screen.** Loading shows the shape of the list; a lost connection keeps the
   last prices and says so.

## Color

| Token | Hex | Use | Contrast |
|---|---|---|---|
| `paper` | `#F5F7F8` | Page background | |
| `surface` | `#FFFFFF` | The list, inputs, chips | |
| `ink` | `#132330` | Text, prices, the stats readout values | 16.0:1 on surface |
| `ink-muted` | `#566573` | Company names, sector, labels, placeholders | 6.0:1 on surface, 5.5:1 on paper |
| `line` | `#E2E7EA` | Row dividers, card and chip borders | |
| `line-strong` | `#CDD5DA` | Input and button borders | |
| `line-outline` | `#7D8A96` | The dashed outline of the empty states (no match, empty watchlist) | 3.5:1 on surface, 3.3:1 on paper |
| `accent` | `#2251B8` | Primary buttons, focus ring, selected sort | 7.2:1 on surface |
| `gain` | `#0B7A4B` | Up: text, icon, live dot | 5.4:1 on surface |
| `gain-tint` | `#E3F6EC` | Up flash background, advancing pill | gain text on it 4.8:1 |
| `loss` | `#C23A2E` | Down: text, icon | 5.3:1 on surface |
| `loss-tint` | `#FDECEA` | Down flash background, declining pill | loss text on it 4.7:1 |
| `warn` / `warn-tint` | `#7A4F00` / `#FFF4DB` | Reconnecting banner | 6.5:1 |
| `skeleton` | `#E9EDF0` | Loading placeholders | |

Light theme only for now. Every text color meets WCAG AA (4.5:1) on the background it sits on,
including during a flash.

### Sector tints (letter avatars)

The letter is drawn in the deep tone on the tint; every pair is above 5.5:1.

| Sector | Tint | Letter |
|---|---|---|
| Technology | `#E4EBFB` | `#2443A0` |
| Communication Services | `#EFE6FA` | `#6531A8` |
| Consumer Discretionary | `#FCE8F0` | `#A3245C` |
| Consumer Staples | `#FFF0DD` | `#8F4F00` |
| Financials | `#E2F1F5` | `#0F5F73` |
| Health Care | `#E3F4F1` | `#116254` |
| Industrials | `#ECEEF1` | `#3D4A57` |
| Energy | `#FFF5CC` | `#7A5B00` |
| Utilities | `#E8F0E0` | `#46612A` |
| Real Estate | `#F6E9E1` | `#8A4524` |
| Materials | `#EEEAE4` | `#5E5246` |
| Any other sector | `#ECEEF1` | `#3D4A57` |

## Type

One family: the system UI font (`system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI',
Roboto, sans-serif`; SF Pro on Apple devices). Why not a web font: no download, no layout shift
while it loads, and SF Pro and Segoe UI both have proper tabular figures, which matter more on
this screen than a distinctive face. The character comes from weight and size instead.

| Role | Size / line height | Weight | Notes |
|---|---|---|---|
| Page title ("Markets") | 32/38 (phone 26/32) | 700 | Letter spacing -0.02em |
| Empty and error headings | 18/26 | 700 | |
| Body, inputs, buttons | 15/22 (buttons 14) | 400 (buttons 600) | |
| Symbol | 15/20 | 650 | |
| Price | 15/20 | 650 | Tabular figures |
| Change, change % | 15/20 (phone 13/18) | 600 | Tabular figures |
| Company name, sector, labels | 13/18 to 14/20 | 400 | `ink-muted` |
| Chips, breadth pills | 13/20 | 600 | Counts in tabular figures |
| Stats readout | 13/20 | labels 400 `ink-muted`, values 600 `ink` | Values in tabular figures |

**Every number uses `font-variant-numeric: tabular-nums`** (Tailwind `tabular-nums`): prices,
changes, counts, the updates-per-second and rows-per-tick buttons, the Stocks select, the stats
readout and the breadth pills, so digits never jump as they change.

## Numbers

Formatters are created once at module level (`Intl.NumberFormat`, locale `en-US`).

| Value | Format | Examples |
|---|---|---|
| Price | US dollars, 2 decimals, thousands separator | `$231.04`, `$4,512.30` |
| Change | Sign, 2 decimals, no currency | `+1.24`, `−2.13`, `0.00` |
| Change % | Sign, 2 decimals, `%` without a space | `+0.54%`, `−1.29%`, `0.00%` |
| Counts | Thousands separator | `5,000 stocks`, `12 of 151 stocks` |
| Missing or not a finite number | Em dash | `—` |

The minus sign is the real minus `−` (U+2212), which lines up with `+` and is read as "minus"
by screen readers. Zero has no sign and no icon.

## Up and down

| Direction | Color | Icon | Sign |
|---|---|---|---|
| Up (change > 0) | `gain` | Small filled triangle pointing up | `+` |
| Down (change < 0) | `loss` | Small filled triangle pointing down | `−` |
| Unchanged | `ink-muted` | none | none |

The direction comes from `change`, and Change and Change % always agree. The price itself stays
`ink`; only its flash is tinted. Icons are decorative (`aria-hidden`): the sign carries the
meaning for screen readers.

## Letter avatars

A 36 px circle (40 px column on phone) with the first character of the symbol, 15 px bold, in the
sector's colors. Decorative (`aria-hidden`), since the symbol is written next to it.

## Layout

Content width at most 1,120 px, centered, 32 px side padding (16 px on phone). The page scrolls,
not an inner box, so the phone's address bar can collapse.

### Desktop (640 px and wider): a table

```
Markets                                         (i) Simulated prices   (●) Live
151 stocks

[ Search by name or symbol ]  Stocks [151 v]  [Pause]  Rows per tick [5%|20%|50%]
                                               Updates per second [1|10|30|60]
(▲ 812 advancing) (▼ 640 declining)                 fps 120 · p95 8.4 ms · cells/s 2,340 · msg/s 60

┌──────────────────────────────────────────────────────────────────────────────┐
│ Symbol ▲                   Sector               Price     Change   Change %  │  sticky
├──────────────────────────────────────────────────────────────────────────────┤
│ (A) AAPL                   Technology         $231.04    ▲ +1.24   ▲ +0.54%  │  60 px
│     Apple Inc.                                                               │
│ (M) MSFT                   Technology         $413.07    ▼ −2.13   ▼ −0.51%  │
│     Microsoft Corporation                                                    │
└──────────────────────────────────────────────────────────────────────────────┘
```

- Columns: the stock (avatar, symbol, company name) 38 %, Sector 20 %, then Price, Change and
  Change %, right-aligned. The first column's header reads "Symbol", the key it sorts by.
- **Rows are exactly 60 px**: text never wraps (ellipsis instead), so the virtualizer can use a
  fixed size.
- The header row sticks to the top of the viewport while the page scrolls.
- Sortable headers (Symbol, Sector) are buttons with an arrow for the current direction and
  `aria-sort` on the header cell. The price columns are not sortable (see the proposal).

### Phone (below 640 px): cards

```
Markets
151 stocks
(i) Simulated prices                    (●) Live
[ Search by name or symbol                     ]
[ Symbol, A to Z  v ]         Stocks [ 151  v ]
[Pause]
Rows per tick                    [5%|20%|50%]
Updates per second               [1|10|30|60]
  fps       p95        cells/s     msg/s
  120       8.4 ms     2,340       60
(▲ 812 advancing)  (▼ 640 declining)
┌──────────────────────────────────────────────┐
│ (A)  AAPL                          $231.04   │  68 px
│      Apple Inc.                  ▲ +0.54%    │
├──────────────────────────────────────────────┤
│ (B)  BRK.B                         $458.90   │
│      Berkshire Hathaway Inc. Cl…  ▼ −0.24%   │
└──────────────────────────────────────────────┘
```

- One white surface with hairline dividers, not a separate floating card per stock.
- **Cards are exactly 68 px**; the company name is cut with an ellipsis.
- Sector and Change are left out on phone; sorting moves to a select ("Symbol, A to Z").
- Everything works at 375 px wide without sideways scrolling.

## Parts of the screen

- **Title and count.** "Markets", then the number of stocks: `151 stocks`, or `12 of 151 stocks`
  while a search is active.
- **Simulated prices.** A quiet outlined chip with an info icon, always visible next to the
  connection state. Its tooltip and accessible description: "Prices come from a simulator, not a
  real market feed."
- **Connection state.** A chip with a dot and a word, announced politely (`role="status"`):

  | State | Dot | Word |
  |---|---|---|
  | `connecting` | Hollow, `ink-muted` | Connecting |
  | `live` | `gain` | Live |
  | `reconnecting` | Amber `#D08A00` | Reconnecting |
  | `offline` | `ink-muted` | Offline |

- **Search.** One input, label "Search stocks" (visually hidden), placeholder "Search by name or
  symbol". Matches the symbol or the company name, ignoring case, as you type.
- **Sort.** By symbol or by sector, A to Z or Z to A; stocks in the same sector keep symbol
  order. Desktop: the Symbol and Sector header buttons; clicking the active one reverses it.
  Phone: a select with "Symbol, A to Z", "Symbol, Z to A", "Sector, A to Z", "Sector, Z to A".
  Default: symbol A to Z. Company names are found with search rather than sorted.
- **Updates per second.** A segmented control (a toggle group with one pressed button) with 1, 10, 30 and 60. The selected
  option is the rate this connection asked for; it starts at the server's default (10).
- **Stocks, Pause, Rows per tick, the stats readout and the breadth pills:** see
  [the toolbar](#the-toolbar-live-controls).

### The toolbar (live controls)

Added by feature 6 (OpenSpec change `live-controls`, design decision 9), modelled on tablecn's
rapid data-grid demo: everything a tester needs to load the list and see what it costs, always
on screen. Existing shadcn components only.

**Desktop (640 px and wider): three lines** under the title (diagram [above](#desktop-640-px-and-wider-a-table)).

- Row 1, left to right: search, Stocks, Pause, Rows per tick, 16 px apart. Search takes the
  width left over, at least 220 px and at most 384 px. Each label sits 12 px before its control.
- Updates per second sits on its own line under row 1, right-aligned. The page column is at most
  1,056 px wide (1,120 px less its padding) and all five controls need about 1,090 px, so they
  never fit on one line (decided at the run report, 2026-12-18). On narrower windows row 1 wraps
  further, never scrolling sideways.
- Then the breadth pills on the left and the stats readout on the right, 8 px below.
- Controls are 32 px high (search 36 px), as the updates-per-second control is today.

**Phone (below 640 px): one column** (diagram [above](#phone-below-640-px-cards)), 12 px between
lines:

1. Search, full width.
2. Sort select on the left; "Stocks" and its select on the right.
3. Pause, on its own line.
4. "Rows per tick" and its options. Pause and Rows per tick need about 355 px together, more than
   the 343 px a 375 px screen leaves, so they take a line each (decided at the run report).
5. "Updates per second" and its options, as today.
6. The readout as a grid of 4 equal columns: label (13/18, `ink-muted`) above value (13/20, 600).
7. The breadth pills, side by side.

Every control is 40 px high on a phone; each option of a toggle group at least 40 px wide.

| Part | Component | Look and behaviour |
|---|---|---|
| **Stocks** | `NativeSelect`, with a visible `<label>` "Stocks" | Options `151`, `1,000`, `5,000`, `20,000` (values 151, 1000, 5000, 20000); default 151. Picking one replaces `?stocks=` in the address (removed for 151) and loads that list; search, sort and scroll stay. The select shows the picked value at once, also while that list loads or if it fails |
| **Pause / Resume** | `Button`, outline | "Pause" with a pause icon while live; "Resume" with a play icon while paused, then filled `accent` with white text so the way back is easy to find. Fixed width (the wider of the two labels) so the row does not shift. Icons are decorative; the label says the state, so no `aria-pressed`. Leaving Markets resumes |
| **Rows per tick** | `ToggleGroup`, like Updates per second, named by its visible label "Rows per tick" | Options `5%`, `20%`, `50%`; default `20%`. Arrow keys move between options, Enter or Space selects. The choice is kept for the tab, across screens and reconnects |
| **Updates per second** | `ToggleGroup` | Unchanged: 1, 10, 30, 60 |
| **Stats readout** | Plain text in a `<dl>` (terms and values) | Four values, each over the last second and refreshed once a second; `—` until the first second has passed. Not focusable, no live region |
| **Breadth pills** | Two `Badge`s, fully round | Advancing: `gain` text on `gain-tint`, up triangle, `812 advancing`. Declining: `loss` text on `loss-tint`, down triangle, `640 declining`. The triangle is decorative; the word says the direction, so colour is never the only signal. Counts with a thousands separator. `— advancing` and `— declining` in `ink-muted` on `muted` before the first count and when the server sends none. Paused or disconnected: the last counts stay. Not focusable, no live region |

**Readout values** (one small component with its own `requestAnimationFrame` loop; it re-renders
only itself, never the list):

| Label | Value | Format |
|---|---|---|
| `fps` | Animation frames in the last second | Whole number: `120` |
| `p95` | 95th percentile of the intervals between consecutive animation frames in the last second (what tablecn shows; not the perf test's "frame work") | One decimal and `ms`: `8.4 ms` |
| `cells/s` | Rows updated in the last second × 3 (the live cells of a row: price, change, change %). 0 while paused | Thousands separator: `2,340` |
| `msg/s` | Socket messages received in the last second, of any type | Whole number: `60` |

The breadth pills count the stocks of the chosen list (`breadth` = the list size), not only the
rows on screen: Markets asks the server for them when it opens and when the size changes, and
turns them off when you leave.

## States

| State | What you see | Screenshot |
|---|---|---|
| Loading the list | "Loading stocks" under the title, 8 skeleton rows (or cards) in the list's shape, `aria-busy` on the list. Skeletons pulse gently, not at all for reduced motion | `desktop-loading.png`, phone board |
| Live | Prices, the green Live chip, flashes on change | `desktop-live.png`, phone board |
| Paused | The button reads "Resume" (filled `accent`); prices and pills hold still, no flashes; `cells/s` reads 0. The connection chip still says Live: the connection is up, only the stream is paused. Rows scrolled into view still get their price | |
| Loading another stock count | The first time a size is picked in the page session: the loading state below the toolbar, the toolbar stays usable and the Stocks select already shows the new size. A size loaded before shows at once from memory | |
| No price yet for a row | Em dash in Price, Change and Change %, until the snapshot arrives | |
| No search results | "No stocks match "zzz"", "Try a symbol like AAPL or part of a company name.", button "Clear search" | `desktop-empty.png`, phone board |
| List failed to load | "Couldn't load the stock list", "The server didn't answer. Check that it's running, then try again.", primary button "Try again". The rest of the page keeps working | `desktop-error.png` |
| Reconnecting | Amber banner under the header: "**Reconnecting to live prices.** You're seeing the last prices received." Prices stay, flashes stop | `desktop-reconnecting.png` |
| Offline (browser) | Grey banner: "**You're offline.** Prices will update when your connection is back." Prices stay, flashes stop | phone board |
| Page out of date (server refused the version) | Grey banner: "**This page is out of date.** Reload it to keep getting prices." with a "Reload" button | `desktop-outdated.png` |
| Offline before the list ever loaded | The error state, with the offline banner above it | |

A cached list (see decision 0008) shows at once, even while offline; the live state then comes
from the connection chip, never from the list.

## Motion: the price flash

- When a row's price changes while it is on screen, its price cell gets a short background
  flash: `gain-tint` for up, `loss-tint` for down, fading to transparent over 700 ms (ease-out).
- Done with the Web Animations API on the cell element from a ref, never with React state.
  A new change restarts the animation instead of stacking.
- Skipped when `prefers-reduced-motion: reduce` is set, when the connection is not `live`, and
  while the list is scrolling fast. Rows that scroll into view do not flash for their first value.

## Accessibility

- The desktop list is a real table (`<table>`, `<th scope="col">`). Because it is virtualized,
  the table carries `aria-rowcount` (all rows plus the header) and each rendered row its
  `aria-rowindex`. On phone the cards are a list (`<ul>`/`<li>`) with each item's text readable
  in order: symbol, company, price, change.
- Prices are not live regions: announcing 60 updates a second would make the page unusable with
  a screen reader. Neither are the stats readout and the breadth pills, which change every
  second. The connection chip is the only visible live region (polite); the watchlist
  adds one visually hidden region that speaks only after the user presses a star (see below).
- Keyboard: Tab reaches search, the sort select (phone), Stocks, Pause, Rows per tick and
  Updates per second (arrow keys move inside both toggle groups), the sort headers (desktop)
  and the retry buttons, in that order. The readout and the pills are not focusable. Focus is
  always visible: a 2 px `accent` outline with 2 px offset.
- Every control has an accessible name: "Search stocks", "Sort stocks", "Stocks", "Pause" or
  "Resume", "Rows per tick" and "Updates per second" (the groups), and each option its text.
- Touch targets at least 40 px high on phone: search, sort select, Stocks, Pause, every option
  of Rows per tick and Updates per second, the "Simulated prices" chip, both view options and
  every star.
- Zero serious or critical axe violations at 1280 x 800 and 375 x 812, in the live, loading,
  empty and error states.

## How this maps to shadcn/ui and Tailwind

Set in the web app's global stylesheet as shadcn theme variables, so shadcn components pick them
up without overrides:

| shadcn variable | Value |
|---|---|
| `--background` | paper |
| `--foreground` | ink |
| `--card`, `--popover`, `--input` background | surface |
| `--muted`, `--muted-foreground` | `#E8ECEF`, ink-muted |
| `--border`, `--input` | line, line-strong |
| `--primary`, `--primary-foreground` | accent, white |
| `--ring` | accent |
| `--destructive` | loss |
| `--radius` | 10 px (cards and the list surface 16 px, chips fully round) |

Extra variables for this app: `--gain`, `--gain-tint`, `--loss`, `--loss-tint`, `--warn`,
`--warn-tint`, and one tint/letter pair per sector. shadcn components used on this screen:
`Input`, `Button` (Pause / Resume), `ToggleGroup` (updates per second, rows per tick),
`NativeSelect` (phone sort and Stocks: the OS picker), `Badge` (chips, breadth pills),
`Skeleton`, `Alert` (banners), `Tooltip` (simulated prices), `Table`.

## Stock page (feature 3)

The job: **check one stock**. Where is it now, and how did it get here? The live price leads,
the chart answers the second question, and nothing else competes with them.

### Layout

Same content width and padding as Markets. The page scrolls; nothing is fixed.

```
Desktop (640 px and wider)
< Markets                                      (i) Simulated prices   (●) Live

(A)  Apple Inc.                                                      [ slot ]
     AAPL   Technology

$231.04
▲ +1.24   ▲ +0.54%   since previous close

[ 1D | 1W | 1M | 1Y ]
┌──────────────────────────────────────────────────────────────────────────────┐
│                                              $229.41   Tue, Dec 16, 2:30 PM  │  label
│  chart: area line, price scale on the right                          231.04  │  360 px
│                                                                              │
│  10 AM        12 PM        2 PM        4 PM        6 PM                      │
└──────────────────────────────────────────────────────────────────────────────┘
                                                          Chart by TradingView
```

```
Phone (below 640 px)
< Markets
(i) Simulated prices                    (●) Live
(A)  Apple Inc.                       [ slot ]
     AAPL   Technology
$231.04
▲ +1.24   ▲ +0.54%
since previous close
[  1D  |  1W  |  1M  |  1Y  ]           full width
┌──────────────────────────────────────────────┐
│ $229.41   Tue, Dec 16, 2:30 PM               │
│ chart                                        │  260 px
└──────────────────────────────────────────────┘
                          Chart by TradingView
```

- **Back link.** "Markets" with a chevron, a quiet ghost button, 40 px tap area on phone.
- **Title row.** A 48 px letter avatar in the sector's colors; the company name is the page's
  `<h1>` (32/38, phone 26/32, 700, letter spacing -0.02em, wraps if long); under it the symbol
  (15/20, 650) and the sector (14/20, `ink-muted`) side by side with 12 px between. At the end
  of the row, an empty 40 x 40 px slot keeps the place of the watchlist star (feature 4).
- **Price block.** The price is the largest number on the page: 40/44, 700, tabular figures,
  `ink`, with the same flash as a list row. Change and change percent under it, 15/20, 600,
  with sign, icon and color as on Markets, then "since previous close" in `ink-muted`.
- **Range tabs.** A segmented control in the style of the updates-per-second control (shadcn
  `Tabs`): 1D, 1W, 1M, 1Y; the selected one on `surface` with a `line-strong` border, the
  others `ink-muted`; 32 px high on desktop, 40 px on phone, where it takes the full width.
- **Chart card.** `surface`, `line` border, 16 px radius, 16 px padding. The crosshair label sits
  in the card's top row, right-aligned on desktop and left-aligned on phone: price in 15/20 650
  tabular figures, date and time in 13/18 `ink-muted`; empty (keeping its height) when nothing
  is pointed at. The credit "Chart by TradingView" sits under the card, right-aligned, 12/16,
  `ink-muted`, underlined on hover.

### The chart

- An area chart: line in `accent`, 2 px; fill from `accent` at 16 % opacity at the line to
  transparent at the bottom. One color whatever the direction: green and red stay reserved for
  the change figures, which already say up or down.
- Horizontal grid lines in `line`, no vertical ones. Axis text 12 px, system font, `ink-muted`.
  Price scale on the right, with the current value labeled in `accent`; prices as `$1,234.56`.
- Time labels in the browser's time zone: 1D hours ("2 PM"), 1W and 1M day and month ("Dec
  16"), 1Y month and year ("Dec 2025"). The crosshair label always gives date and time ("Tue,
  Dec 16, 2:30 PM"), on 1Y the date only ("Dec 16, 2025").
- Crosshair: dashed `ink-muted` lines and a 4 px dot on the line. No zoom and no panning: a
  swipe on a phone scrolls the page.
- The last point follows the live price quietly; nothing else on the chart moves.

### States

| State | What you see |
|---|---|
| Stock list loading, nothing cached | Skeletons in place of the name, symbol and sector; price shows `—`; the chart area loads in parallel |
| History loading | Tabs active; the chart card holds a skeleton of the same height (`aria-busy`) |
| No price yet | `—` in price, change and change percent; the chart shows the history |
| History failed | In the card: "Couldn't load the price history", "The server didn't answer. Check that it's running, then try again.", button "Try again". Price and tabs keep working |
| Chart code failed | In the card: "Couldn't load the chart", "Check your connection, then try again.", button "Try again" |
| Offline, no history yet | In the card: "You're offline. The chart will load when your connection is back." The offline banner shows above, as on Markets |
| Stock not found | No price, tabs or chart. Heading "No stock called NOPE", "Check the symbol, or find the stock in Markets.", primary link "Go to Markets" |
| Stock list failed, nothing cached | "Couldn't load this stock", "The server didn't answer. Check that it's running, then try again.", button "Try again" |
| Reconnecting, offline, out of date | The same banners as Markets, under the title row |

**Page not found** (any other address): heading "Page not found", "There's nothing at this
address.", primary link "Go to Markets".

### Rows as links (Markets)

Every row and card opens its stock page: the whole row is the click target, the symbol and
company name form the link's text. Rows get a `paper` background on hover and the pointer
cursor; the focus outline goes around the whole row (desktop) or card (phone).

### Accessibility

- The chart canvas is hidden from assistive technology; a visually hidden caption gives the
  range, first and last price, the change, the low and the high.
- After moving to another screen inside the app, focus goes to its `<h1>`; the tab title names
  the screen ("AAPL, Apple Inc. – Mini Trading App").
- Zero serious or critical axe violations at 1280 x 800 and 375 x 812 in the live, loading,
  history error and not-found states.

## Watchlist (feature 4)

The job: **keep the stocks you follow one tap away.** The watchlist is a view of Markets, not a
new screen: the same list, header and controls, showing only the stocks you starred.

### Layout

```
Desktop (640 px and wider)
Markets                                         (i) Simulated prices   (●) Live
3 stocks in your watchlist

[ All | Watchlist  3 ]
[ Search by name or symbol ]  Stocks [151 v]  [Pause]  Rows per tick [5%|20%|50%]
                                               Updates per second [1|10|30|60]
(▲ 812 advancing) (▼ 640 declining)                 fps 120 · p95 8.4 ms · cells/s 2,340 · msg/s 60
┌──────────────────────────────────────────────────────────────────────────────┐
│ Symbol ▲                Sector             Price    Change  Change %         │
├──────────────────────────────────────────────────────────────────────────────┤
│ (A) AAPL                Technology       $231.04   ▲ +1.24  ▲ +0.54%    ★    │
│     Apple Inc.                                                               │
│ (M) MSFT                Technology       $413.07   ▼ −2.13  ▼ −0.51%    ★    │
└──────────────────────────────────────────────────────────────────────────────┘
```

```
Phone (below 640 px)
Markets
3 stocks in your watchlist
(i) Simulated prices                    (●) Live
[      All      |     Watchlist  3     ]       full width
[ Search by name or symbol                     ]
[ Symbol, A to Z  v ]         Stocks [ 151  v ]
[Pause]
Rows per tick                    [5%|20%|50%]
Updates per second               [1|10|30|60]
  fps       p95        cells/s     msg/s
  120       8.4 ms     2,340       60
(▲ 812 advancing)  (▼ 640 declining)
┌──────────────────────────────────────────────┐
│ (A)  AAPL                     $231.04    ★   │  68 px
│      Apple Inc.             ▲ +0.54%         │
└──────────────────────────────────────────────┘
```

- **The switch.** "All" and "Watchlist" as a segmented control in the style of the range tabs
  (shadcn `Tabs`), under the header and above the search box, 24 px below the header (or the
  banner) and 16 px above the search box, so it reads as the list's control, not part of the
  title: `w-fit` and 32 px high on desktop, full width and 40 px high on phone. "Watchlist"
  carries the count of saved stocks in 13/20 600 tabular figures, `ink-muted` (`ink` when
  selected), 6 px after the word; screen readers hear "Watchlist 3".
- **The star column (desktop).** A last column 56 px wide with no visible header (its header
  cell is named "Watchlist" for screen readers). Every other column keeps its share.
- **The star on a card (phone).** At the very end of the card, after the price block, with
  4 px between. The company name gives up the width.
- **Header subtitle in the Watchlist view.** `3 stocks in your watchlist`, `1 stock in your
  watchlist`, `1 of 3 stocks in your watchlist` while searching, and `0 stocks in your
  watchlist` over the empty watchlist whatever the search text. The title stays "Markets".

### The star

- A 40 x 40 px button with a 20 px star icon (lucide `Star`, 2 px stroke) in its center, round
  hover background `muted`, the usual 2 px `accent` focus outline.
- **Off**: outlined star in `ink-muted`. **On**: star filled and stroked in `accent`. Shape and
  fill say the state as well as color; `aria-pressed` says it to assistive technology.
- Its accessible name is always "Watch AAPL"; the state is `aria-pressed`, never the name.
- On the stock page it sits in the 40 x 40 px slot at the end of the title row (kept empty while
  the stock is not known yet, and absent on "No stock called").
- No motion: the star changes at once. A press answers itself; nothing to draw attention to.

### States

| State | What you see |
|---|---|
| Watchlist with stocks | The list as on All, only the starred stocks |
| Empty watchlist | In the list area: a star icon, "Your watchlist is empty", "Press the star next to a stock to add it here.", outline button "Show all stocks" (switches to All). Shown even with search text |
| Search with no match in the watchlist | As on All: "No stocks match “zzz”" and "Clear search" |
| Storage not available | Under the switch, in the Watchlist view only, one muted line (13/18, `ink-muted`): "Your watchlist can't be saved in this browser. It lasts until you reload or close the page." No banner |
| Loading, list failed, connection banners | As on All |

A starred stock that the list does not hold (for example a generated stock while Stocks shows
151, or after a change of `STOCK_COUNT`) is not shown or counted, and stays saved for when the
list has it again.

### Removing from the Watchlist view

Pressing a star in the Watchlist view takes the row out at once. If the star had focus, focus
moves to the star of the row now in its place, or of the row above if it was the last, or to
"Show all stocks" when the watchlist is empty, or to "Clear search" when the search matches none
of the stocks left.

### Accessibility

- After each press of a star, a visually hidden polite live region says "AAPL added to your
  watchlist." or "AAPL removed from your watchlist.". Changes from another tab are not
  announced.
- Tab order on Markets: the selected view option, the search box, the sort select (phone),
  Stocks, Pause, Rows per tick, Updates per second, the sort headers (desktop), then per row the
  row's link and its star. The arrow keys move between "All" and "Watchlist".
- Touch targets on phone: both view options and every star at least 40 px high.
- Zero serious or critical axe violations at 1280 x 800 and 375 x 812 in the Watchlist view
  with stocks, the empty watchlist and the stock page with its star.

## Not in this design yet

Dark theme.

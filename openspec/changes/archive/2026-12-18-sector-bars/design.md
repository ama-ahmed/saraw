# Design: sector bars

## Decisions

- **Order.** Sector names from the latest `summary` (or the loaded list's sectors before one
  arrives), sorted with `localeCompare` A to Z. A sector in the list but not in the summary
  shows `—`. Rows never move with the figures.
- **Layout.** A `group` named "Sectors today" holding a grid filled column by column, so A to
  Z reads down the first column: three columns (4 + 4 + 3 rows) from 1,280 px, two (6 + 5)
  from 1,024 px, one below. Two columns of 32 px rows were tried first: they took 120 px more
  than the tiles and left the table one row short at 1280 x 800, so there are three columns
  of 24 px rows straight on the page (no card): 100 px, a little less than the tiles. Row grid from 1,024 px: name 158 px (fits "Communication
  Services"), bar (the rest), change % 58 px, counts 56 px. On a phone: name (the rest, up to
  two lines), bar 48 px, change % 60 px, counts 56 px, rows 40 px (touch targets).
- **Bar.** A centre line; the bar grows right (gain colour) for a positive average, left (loss
  colour) for a negative one; length = |average| / max(|averages|, 0.2) × half the track, so a
  calm day does not stretch tiny moves to full length. Under 0.005 %: no bar.
- **Never colour alone.** The change % is signed (`+0.42%`, `−0.18%`), and the counts carry ▲
  and ▼. The bar is hidden from assistive technology; each row is a button whose name is its
  visible name plus a sentence: "Energy, down 0.61% on average, 1 up, 3 down".
- **Pressed row.** `aria-pressed`, a tinted background (`accent-tint`) and a 2 px `primary`
  outline; focus shows the usual focus outline.
- **Cost.** 11 rows re-render once a second with the summary, as the tiles did; nothing per
  tick, nothing above the list.

## Risks / Trade-offs

- **Less colour than the tiles**: the dashboard is calmer. The bars still show leaders and
  laggards at a glance.

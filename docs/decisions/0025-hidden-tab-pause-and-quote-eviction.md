# 0025. Pause the stream in a hidden tab; forget quotes nobody reads or subscribes to

Status: accepted · Date: 2026-12-19 · OpenSpec change `background-tab-and-quote-eviction`

## Context
The production review found two front-end costs. A hidden tab kept receiving, parsing and
validating up to 60 price messages a second that nobody could see (battery and data for the
user, CPU and bandwidth for the server). And the quote store kept every stock it ever received,
with its 32-point sparkline, until a reload: memory grew with scrolling, and a stock nobody
watched kept an old price as if it were known.

The contract already has a per-connection pause (`config.paused`): the server sends no
`quotes`, `breadth`, `rank` or `summary`, keeps heartbeats, and after a resume sends the latest
value of every changed symbol. List cells read the store without subscribing, while the list's
subscription window subscribes rows near the screen without reading them; the sparkline only
comes in a `snapshot`.

## Options
Hidden tab:
- A. Send `paused` true on `visibilitychange` to hidden, false when visible; kept apart from the
  user's Pause.
- B. Close the socket while hidden, reconnect when visible.
- C. Pause on window `blur`.

Quote store:
- D. Forget a quote once, for 30 seconds, nothing reads it and nothing subscribes to it.
- E. Keep the latest N quotes (a size cap).
- F. Forget a quote as soon as its last reader leaves.

## Decision
A and D.

## Trade-offs
| | A (pause) | B (close) |
|---|---|---|
| Server work while hidden | heartbeat only | none |
| Coming back | prices catch up in one batch | reconnect, resubscribe, "Connecting" shown |
| Contract | existing message | existing behaviour |

C was dropped: a window that lost focus can still be on screen next to another one.

| | D (idle 30 s, not subscribed) | E (cap) | F (at once) |
|---|---|---|---|
| Live rows ever dropped | never | if the cap is below what is subscribed | never |
| Stale prices | gone after 30 s | kept until pushed out | gone at once |
| Scrolling and page changes | instant within 30 s | instant | `—` flashes on every remount |

What we give up: a row scrolled back after more than 30 seconds shows `—` for one round trip
instead of a price that may be minutes old; a hidden tab's server connection still costs a
heartbeat and its per-connection state.

## When to revisit
- If many users leave tabs hidden for hours: close the socket after a long hidden time (B on
  top of A).
- If the universe of symbols grows far past 20,000: a cap on top of D as a safety net.

## Evidence
- Load test (2026-12-19, README "Trade-offs at scale"): about 36 KB a second per user at 10
  updates a second; a paused connection sends none of it.

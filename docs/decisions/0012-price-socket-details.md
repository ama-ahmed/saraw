# 0012. Price socket details: hello first, reject versions after the handshake, send only the latest value

Status: accepted · Date: 2026-12-17

## Context
Decision 0002 fixed the shape of the price socket (subscribe by symbol, snapshot, batched
quotes). Feature 1 (OpenSpec change `market-data-stream`) had to settle the rest before both
apps could be built from `docs/api/socket.md` without sharing code (0011): how a client learns
the server accepted it, what happens with a wrong version, how batches are formed, and what to
do with a client that cannot keep up. The server must serve 5,000 simulated symbols at up to
60 batches a second per connection.

## Options
- **Server library.** A. Raw `ws` on Fastify's `upgrade` event. B. `@fastify/websocket` (official,
  built on `ws`). C. Socket.IO.
- **Connection handshake.** A. No first message; both apps hard-code heartbeat and defaults.
  B. A `hello` message with the accepted version, the default tick rate and the heartbeat interval.
- **Wrong version.** A. Refuse the HTTP upgrade with a 4xx. B. Accept, send
  `error unsupported_version`, close with application code 4000.
- **Batching.** A. The simulator pushes every change to the connections subscribed to it.
  B. Each connection, at its own tick rate, sends the symbols that changed since it last sent
  them, with the latest value only.
- **Slow clients.** A. Queue every batch. B. Skip batches while more than 1 MiB is unsent.
- **Oversized client message.** A. Read it, answer with an `error`, keep the connection.
  B. Close with the standard code 1009 before buffering it.

## Decision
B in every row.

## Trade-offs
| | Chosen | What we give up |
|---|---|---|
| `@fastify/websocket` | Same port and server as REST, ping/pong, size limit and a test helper built in | One more dependency (plus `@types/ws`) than raw `ws`. Socket.IO would have given reconnect for free, but its own framing would have to be documented in the contract and costs ~15 KB in the browser |
| `hello` first | `live` means "server accepted this version", and the heartbeat interval is written once, by the server; an older web app keeps working if the server changes it | One more message type to document and test |
| Reject after the handshake | Browsers hide the status of a failed handshake (close code 1006 only), so a refused upgrade looks like "server down" and the client would retry forever. With the error the client goes `offline` and stops | The server accepts a connection it is about to close |
| Latest value since last sent | Per-connection work is proportional to its own subscriptions (at most 1,000), not to the 300,000 changes a second the simulator makes at 5,000 symbols; "latest value only" needs no extra code | Intermediate prices between two batches are never sent (fine for a price list; a trade tape would need A) |
| Skip slow clients | Server memory per connection stays bounded; when the client catches up, the next batch brings every changed symbol up to date | A slow client sees fewer, larger jumps |
| Close on oversized messages | The server never holds a huge message in memory | No friendly `error` for it; the web app sends about 13 KB at most |

The server pings every `heartbeatMs` (5 s) and closes a client that missed the previous ping:
cheap, and browsers answer pings themselves.

## When to revisit
- Several server instances: fan-out moves to a pub/sub layer (0002); batching per connection
  stays.
- A feature that needs every trade (a tape, volume charts): add a message type with its own
  delivery rule instead of changing `quotes`.
- Profiling of the stock list shows decoding cost: see 0007 (worker) before changing the wire
  format.

## Evidence
- Simulator step at 5,000 symbols: about 0.07 ms (unit test in `simulator.test.ts`, 2026-12-17).
- Checked by hand through the dev proxy: `hello`, `snapshot`, `unknown_symbol`, then `quotes`
  with `seq` 1 to 47 in 6 s at 20 ticks/s.
- Server CPU with one client at 60 ticks per second and 1,000 subscriptions, 5,000 stocks, 3 s
  in process: 8.6 % of one core, with 59 `quotes` messages per second received
  (`apps/server/src/socket/cpu.test.ts`, 2026-12-17; the client's parsing runs in the same
  process, so this is an upper bound; the test fails at 50 %).

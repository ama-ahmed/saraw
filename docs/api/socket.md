# Price socket (protocol version 1)

One WebSocket per browser tab carries every live price the web app shows. The client
subscribes by symbol (decision 0002), the server sends a snapshot and then batched changes at
the rate the connection asked for. Rules for changing this document are in
[README.md](README.md).

## Connecting

Address: `GET /ws?v=1` on the server, upgraded to a WebSocket. Same host and port as the REST
API (`8080` in local development).

| Query parameter | Type | Meaning |
|---|---|---|
| `v` | decimal integer | The protocol version the client speaks, written without sign, spaces, decimal point or leading zeros. Supported: exactly `1` |

Other query parameters are ignored.

How the web app builds the address:

| `VITE_API_URL` | Socket address |
|---|---|
| empty (default) | The page's own origin with `http` replaced by `ws` and `https` by `wss`, plus `/ws?v=1`. In development `http://localhost:5173/` gives `ws://localhost:5173/ws?v=1`; the Vite dev server proxies `/ws` (WebSocket upgrade enabled) to the server |
| a URL, for example `https://api.example.com` | That URL with `http` replaced by `ws` and `https` by `wss`, without a trailing slash, plus `/ws?v=1`: `wss://api.example.com/ws?v=1` |

What happens after the upgrade:

- **Supported version:** the server sends [`hello`](#hello) as the first message. The
  connection is accepted from then on.
- **Missing, empty or unsupported version** (anything other than exactly `1`: `01`, `1.0`,
  `+1` and `2` are all refused): the server sends one
  [`error`](#error) with code `unsupported_version`, then closes the socket with close code
  **4000** (reason `unsupported_version`). No other message is sent. The server accepts the
  upgrade first and rejects afterwards on purpose: browsers hide the HTTP status of a failed
  handshake, so a client could not tell "wrong version" from "server down".

Browsers do not apply CORS to WebSockets and the server does not check `Origin`: the data is
public.

## Frames and encoding

Every message in both directions is one WebSocket **text** frame holding one JSON object
(UTF-8) with a string field `type`. Each `type` has exactly one shape. Prices are numbers,
times are epoch milliseconds (integers), symbols are upper-case strings. Optional fields are
omitted, never `undefined`.

## Messages

| Direction | `type` | Purpose | Example |
|---|---|---|---|
| client → server | [`subscribe`](#subscribe) | Start receiving prices for these symbols | [`client/subscribe.json`](examples/socket/client/subscribe.json) |
| client → server | [`unsubscribe`](#unsubscribe) | Stop receiving prices for these symbols | [`client/unsubscribe.json`](examples/socket/client/unsubscribe.json) |
| client → server | [`config`](#config) | Set the tick rate of this connection | [`client/config.json`](examples/socket/client/config.json) |
| server → client | [`hello`](#hello) | First message: version accepted, defaults | [`server/hello.json`](examples/socket/server/hello.json) |
| server → client | [`snapshot`](#snapshot) | Current quotes, answer to `subscribe` | [`server/snapshot.json`](examples/socket/server/snapshot.json) |
| server → client | [`quotes`](#quotes) | Batched price changes at the tick rate | [`server/quotes.json`](examples/socket/server/quotes.json) |
| server → client | [`heartbeat`](#heartbeat) | Sign of life | [`server/heartbeat.json`](examples/socket/server/heartbeat.json) |
| server → client | [`error`](#error) | Something the client sent could not be used | [`server/error.json`](examples/socket/server/error.json) |

### Quote

Not a message: the shape of one price inside `snapshot` and `quotes`.

| Field | Type | Meaning and constraints |
|---|---|---|
| `symbol` | string | The stock's symbol, matching the [symbol format](#limits-and-defaults) |
| `price` | number | Last price in US dollars, at least `0.01`, at most two decimals |
| `change` | number | `price` minus the stock's reference price (the simulated previous close, fixed when the server starts), at most two decimals. Negative when the price is lower |
| `changePercent` | number | `change` as a percentage of the reference price, rounded to two decimals: `1.5` means +1.5 %, `-0.75` means -0.75 % |
| `ts` | integer | Epoch milliseconds when the price last changed (not when the message was sent), read from the server's clock. Within one server run, `ts` of a symbol never decreases. Across server runs it is not comparable: after a restart, `ts` can be lower than before (for example on a host whose clock is behind). See [ordering by `ts`](#ordering-by-ts) |

The server guarantees the decimals; readers check types and `price > 0`, and do not reject a
quote for having more decimals.

### subscribe

Client → server. Example: [`examples/socket/client/subscribe.json`](examples/socket/client/subscribe.json).

| Field | Type | Meaning and constraints |
|---|---|---|
| `type` | `"subscribe"` | |
| `symbols` | string[] | Symbols to add to this connection's subscriptions. 1 to 1,000 items, each matching the symbol format. Duplicates are treated as one |

The server answers with exactly one [`snapshot`](#snapshot) holding the current quote of each
known symbol in the message, including symbols that were already subscribed. If some symbols
are not in the server's universe, the known ones are still subscribed and the snapshot is
followed by one `error` with code `unknown_symbol` naming the others. If every symbol is
unknown, the snapshot is empty (`"quotes": []`) and the error follows.

If adding the known symbols would take the connection above 1,000 subscribed symbols, the
whole message is refused: `error` with code `too_many_symbols`, nothing is added and no
snapshot is sent.

**The web app stays within the limit.** It keeps at most 1,000 symbols subscribed on a
connection, counting every symbol it has sent in a `subscribe` and not since in an
`unsubscribe`, whether the server knows the symbol or not. Symbols it needs beyond that wait
on the client, in the order they got their first consumer, and are subscribed as soon as
others are released. When a released symbol makes room for a waiting one, the client sends
the `unsubscribe` before the `subscribe` that takes its place (the server handles messages
in order). So the web app never receives `too_many_symbols`, and never needs more than one
`subscribe` to restore its subscriptions.

### unsubscribe

Client → server. Example: [`examples/socket/client/unsubscribe.json`](examples/socket/client/unsubscribe.json).

| Field | Type | Meaning and constraints |
|---|---|---|
| `type` | `"unsubscribe"` | |
| `symbols` | string[] | Symbols to remove from this connection's subscriptions. 1 to 1,000 items, each matching the symbol format |

No answer. Symbols that are not subscribed (or not in the universe) are ignored without an
error. No `quotes` message sent after the server has handled the `unsubscribe` contains its
symbols.

### config

Client → server. Example: [`examples/socket/client/config.json`](examples/socket/client/config.json).

| Field | Type | Meaning and constraints |
|---|---|---|
| `type` | `"config"` | |
| `tickRate` | integer | Most `quotes` messages per second for this connection, 1 to 60. Other connections are not affected |

No answer. The new rate applies from the next batch. Any other value (0, 61, 2.5, `"30"`) is
refused with `invalid_message` and the rate stays as it was.

### hello

Server → client, first message on every accepted connection. Example:
[`examples/socket/server/hello.json`](examples/socket/server/hello.json).

| Field | Type | Meaning and constraints |
|---|---|---|
| `type` | `"hello"` | |
| `version` | integer | The protocol version accepted for this connection: the client's `v` as a number (`1`) |
| `tickRate` | integer | The tick rate this connection starts with (the default, 10), 1 to 60 |
| `heartbeatMs` | integer | Interval between `heartbeat` messages in milliseconds (5,000), greater than 0 |

The client reads `tickRate` and `heartbeatMs` from `hello` instead of hard-coding them, so the
server can change them without breaking an older web app.

### snapshot

Server → client, the answer to each `subscribe`. Example:
[`examples/socket/server/snapshot.json`](examples/socket/server/snapshot.json).

| Field | Type | Meaning and constraints |
|---|---|---|
| `type` | `"snapshot"` | |
| `quotes` | [Quote](#quote)[] | The current quote of each known symbol of that `subscribe`, each symbol once. Empty when none was known |

### quotes

Server → client, at most `tickRate` times per second. Example:
[`examples/socket/server/quotes.json`](examples/socket/server/quotes.json).

| Field | Type | Meaning and constraints |
|---|---|---|
| `type` | `"quotes"` | |
| `seq` | integer | `1` for the first `quotes` message on a connection, then exactly one more for each following `quotes` message on that connection |
| `quotes` | [Quote](#quote)[] | Subscribed symbols whose price changed since the server last sent them (in a `snapshot` or `quotes`), each symbol once, with its latest value only. Never empty: when nothing changed, no message is sent |

Intermediate prices between two batches are not sent. There is no replay: `seq` lets the
client notice a message it could not use (a gap), not recover it; the next change of each
symbol brings it up to date.

### heartbeat

Server → client, every `heartbeatMs` milliseconds after `hello`, with or without
subscriptions. Example: [`examples/socket/server/heartbeat.json`](examples/socket/server/heartbeat.json).

| Field | Type | Meaning and constraints |
|---|---|---|
| `type` | `"heartbeat"` | |
| `ts` | integer | The server's current time, epoch milliseconds |

### error

Server → client. Example (an `unknown_symbol` error):
[`examples/socket/server/error.json`](examples/socket/server/error.json).

| Field | Type | Meaning and constraints |
|---|---|---|
| `type` | `"error"` | |
| `code` | string | One of the [error codes](#error-codes) below |
| `message` | string | A short English explanation for developers and logs. Not for program logic; its wording can change |
| `symbols` | string[] | Only with `unknown_symbol`: the symbols of that `subscribe` that are not in the universe, each once. Omitted with every other code |

## Error codes

Nothing from a refused message is applied. Unknown extra fields in an otherwise valid message
are ignored, never an error.

| `code` | Sent when | Connection |
|---|---|---|
| `unsupported_version` | The `v` query parameter is missing, empty or not exactly a supported version (`01` is refused) | Closed by the server with close code 4000 right after this message |
| `invalid_json` | A text frame that is not valid JSON | Stays open |
| `invalid_message` | Valid JSON that is not a usable message: not an object; `type` missing or not a string; a known `type` with a missing field or a field of the wrong type; `symbols` empty, longer than 1,000 or with an item not matching the symbol format; `tickRate` not an integer from 1 to 60. Also a binary frame | Stays open |
| `unknown_type` | An object whose `type` is a string other than `subscribe`, `unsubscribe` or `config` | Stays open |
| `unknown_symbol` | A `subscribe` names symbols that are not in the server's universe. Sent after that subscribe's `snapshot`, with the unknown symbols in `symbols` | Stays open |
| `too_many_symbols` | A `subscribe` would take the connection above 1,000 subscribed symbols | Stays open |

A client message larger than 64 KB is not answered with an `error`: the server closes the
connection with the standard close code **1009** (message too big). The web app never comes
near this limit: 1,000 symbols of at most 10 characters take about 13 KB.

## Limits and defaults

| What | Value |
|---|---|
| Socket path and version parameter | `/ws?v=1` |
| Default tick rate (`hello.tickRate`) | 10 per second |
| Tick rate range (`config.tickRate`) | integer, 1 to 60 |
| Heartbeat interval (`hello.heartbeatMs`) | 5,000 ms |
| Symbols per `subscribe` or `unsubscribe` | 1 to 1,000 |
| Subscribed symbols per connection | at most 1,000 |
| Symbol format | `^[A-Z][A-Z0-9.]{0,9}$`: an upper-case letter, then up to 9 upper-case letters, digits or dots (`AAPL`, `BRK.B`) |
| Client message size | at most 64 KB (65,536 bytes); larger closes with 1009 |
| Slow-client threshold | 1 MiB (1,048,576 bytes) of unsent data on the connection |
| Close code after `unsupported_version` | 4000 |
| Close code when the server shuts down | 1001 (going away), reason `server shutting down` |
| Wait for the close handshake when the server shuts down | 2 s after the 1001 close; a socket still open then is dropped |

## Ordering guarantees

On one connection:

1. `hello` is the first message. Nothing else is sent before it.
2. The server handles client messages in the order it receives them. A client may send
   before `hello` arrives; those messages are handled after `hello` is sent (and ignored if
   the version is refused). Clients should still wait for `hello`, because only `hello` tells
   them the version was accepted.
3. The `snapshot` answering a `subscribe` is sent before any `quotes` message that contains
   its symbols. After the snapshot, a symbol appears in `quotes` only when its price changed
   after the snapshot's value.
4. An `unknown_symbol` error comes right after the `snapshot` of the same `subscribe`.
5. `seq` starts at 1 and goes up by exactly 1 with each `quotes` message. `hello`,
   `snapshot`, `heartbeat` and `error` have no `seq`. A new connection starts again at 1.

## Slow clients

Before each batch the server checks how much data is still waiting to be sent on the
connection. Above the slow-client threshold it skips that batch instead of queueing it; a
skipped batch uses no `seq`. Because the next batch carries the latest value of every
subscribed symbol that changed since it was last sent, a slow client loses only intermediate
prices, never the current one, and the server's memory for it does not grow. Only `quotes`
batches are skipped: `snapshot`, `heartbeat` and `error` are always sent.

## Liveness

- **Server to client:** a `heartbeat` every `heartbeatMs` (from `hello`). The client treats a
  silence of more than 2.5 × `heartbeatMs` (12.5 s with the default) as a dead connection:
  it closes the socket and reconnects. Every message counts as a sign of life, not only
  heartbeats.
- **Client to server:** the server also sends a WebSocket ping frame every `heartbeatMs`.
  Browsers answer with a pong on their own. A connection that has not answered the previous
  ping when the next one is due is terminated and all its state is released.
- A connection attempt that has not received `hello` within 10 s counts as failed.

## After a disconnect

Subscriptions, the tick rate and `seq` live in the server's memory for one connection only.
A new connection starts with no subscriptions, the default tick rate and `seq` 1. After every
reconnect, once `hello` has arrived, the client:

1. sends `config` with its tick rate, if it is not the default from `hello`;
2. sends one `subscribe` with all the symbols it keeps subscribed, if there are any. That is
   never more than 1,000 (see [the web app and the limit](#subscribe)), so one message is
   enough. Symbols released while disconnected are not included; waiting symbols take the
   places they freed, in order;
3. receives the `snapshot` for that `subscribe`, which brings every price up to date.

The connection may now be served by a different server run, so the `ts` values in this
snapshot can be lower than the ones the client stored before the disconnect. The client
replaces its stored quotes with the snapshot's all the same (see
[ordering by `ts`](#ordering-by-ts)).

Close codes: after **4000** (`unsupported_version`, or the `error` with that code) the client
does not retry; the page needs a newer build. After any other close (server restart,
network loss, 1006, 1009) it reconnects. When the server shuts down (`SIGTERM` or `SIGINT`),
it closes every price socket with the standard close code **1001** (going away), reason
`server shutting down`. Clients treat 1001 like any other close but 4000: they reconnect with
the delays below. Delays: attempt *n* (from 0) waits a random time
between *base* / 2 and *base*, where *base* = min(0.5 s × 2^*n*, 15 s), so the ranges are
0.25–0.5 s, 0.5–1 s, 1–2 s, 2–4 s, 4–8 s, then 7.5–15 s. The delay starts again from attempt
0 once a connection receives `hello`. While the browser reports it is offline, the client
makes no attempts, and tries again at once when it is back online.

During a shutdown the server waits for each client to answer its 1001 close. A socket whose
close handshake has not finished 2 seconds after the 1001 close (its client's network is gone,
for example) is dropped: the server ends the connection without waiting any longer, so one such
client cannot hold up the shutdown. That client may never see the 1001; it finds the
connection gone as after any network loss (see [liveness](#liveness)) and reconnects.

## Reading tolerantly

The two apps are deployed separately, so each reads what the other sends tolerantly:

- **Unknown fields** are ignored by both sides. Within version 1 the server may add optional
  fields to any message.
- **Unknown server message types** are dropped by the client (counted, logged in
  development), never an error. Within version 1 the server may add new message types.
- **Unknown error codes** are treated by the client as a non-fatal error (logged). Within
  version 1 the server may add codes; only `unsupported_version` ends the connection.
- **Unknown client message types** are answered by the server with `unknown_type`, and the
  connection stays open.
- **Invalid server messages** are dropped by the client and counted. One invalid quote inside
  a `snapshot` or `quotes` is dropped on its own; the valid quotes of that message are used.

### Ordering by `ts`

`ts` is only comparable within one server run. A client that keeps quotes reads them like
this:

- A **`snapshot`** always replaces the stored quote of each of its symbols, whatever its `ts`.
  A client must not use `ts` to reject a quote in a `snapshot`: a snapshot always brings the
  symbol up to date. This is safe because a snapshot holds the server's current values,
  which are never older than what the same connection sent before.
- A quote in a **`quotes`** message may be ignored when its `ts` is lower than the `ts` of
  the stored quote of the same symbol. Within one connection this never happens (see
  [ordering guarantees](#ordering-guarantees)); the rule only protects against a stale
  value.

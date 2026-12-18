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
| client → server | [`config`](#config) | Set the stream settings of this connection: tick rate, and optionally pause, rows per tick, breadth, rank and summary | [`client/config.json`](examples/socket/client/config.json) (tick rate only), [`client/config-stream.json`](examples/socket/client/config-stream.json) (the stream settings), [`client/config-rank.json`](examples/socket/client/config-rank.json) (the stream and rank settings), [`client/config-summary.json`](examples/socket/client/config-summary.json) (every setting, summary included) |
| server → client | [`hello`](#hello) | First message: version accepted, defaults | [`server/hello.json`](examples/socket/server/hello.json) |
| server → client | [`snapshot`](#snapshot) | Current quotes, answer to `subscribe` | [`server/snapshot.json`](examples/socket/server/snapshot.json) |
| server → client | [`quotes`](#quotes) | Batched price changes at the tick rate | [`server/quotes.json`](examples/socket/server/quotes.json) |
| server → client | [`heartbeat`](#heartbeat) | Sign of life | [`server/heartbeat.json`](examples/socket/server/heartbeat.json) |
| server → client | [`breadth`](#breadth) | How many of the first stocks are up, down and unchanged, once a second, only when asked for | [`server/breadth.json`](examples/socket/server/breadth.json) |
| server → client | [`rank`](#rank) | The first stocks in order of price, change, change % or volume, once a second, only when asked for | [`server/rank.json`](examples/socket/server/rank.json) |
| server → client | [`summary`](#summary) | Sectors, top movers and most active of the first stocks, once a second, only when asked for | [`server/summary.json`](examples/socket/server/summary.json) |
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
| `low` | number | The stock's lowest price since the server started, its reference price included, in US dollars, at least `0.01`, at most two decimals. `low` ≤ `price` |
| `high` | number | The stock's highest price since the server started, its reference price included, at most two decimals. `price` ≤ `high` |
| `volume` | integer | Shares of the stock traded since the server started (simulated), 0 or more. Within one server run it never decreases for a symbol; after a restart it starts again from 0 |
| `spark` | number[] | Only in a [`snapshot`](#snapshot), never in [`quotes`](#quotes). The stock's price over the day at exactly 32 points, oldest first, each at least `0.01` with at most two decimals; the last one equals `price`. See [day fields](#day-fields) |

The server guarantees the decimals; readers check types and `price > 0`, and do not reject a
quote for having more decimals.

#### Day fields

`low`, `high`, `volume` and `spark` were added within version 1.

- **Always sent, read as optional.** This server sends `low`, `high` and `volume` in every quote,
  and `spark` in every quote of a `snapshot`. Readers treat all four as optional: a server from
  before this addition sends quotes with `symbol`, `price`, `change`, `changePercent` and `ts`
  only, and such a quote is valid. A quote whose day field is present with the wrong type (a
  `volume` of `1.5`, a `spark` that is not an array of numbers) is invalid like any other (see
  [reading tolerantly](#reading-tolerantly)).
- **The session is the server run.** `low`, `high` and `volume` start when the server starts:
  `low` and `high` at the reference price, `volume` at 0. `volume` grows at every simulator step,
  by about the stock's `averageVolume` (see [rest.md](rest.md#stock)) spread over a 6.5 hour
  session, more when the price moves more. A quote is still sent only when the price changes,
  so the `volume` of a quote is the volume at the moment the quote was taken.
- **`spark` is the `1D` history, shortened.** Its 32 prices are points of the same history
  [`GET /api/stocks/{symbol}/history?range=1D`](rest.md#get-apistockssymbolhistory) would answer
  at that moment: of the 288 points, those at the indices ⌊*i* × 287 / 31⌋ for *i* = 0 to 31
  (the first, the last and 30 evenly spaced between). So it covers the last 24 hours, its last
  point is the live price, and a line drawn from it agrees with the stock page's chart. It
  carries no times: the client knows the range.
- **`low` and `high` are not the `spark`'s bounds.** They cover the server run; `spark` covers 24
  hours of simulated history. A `spark` point can be below `low` or above `high`.
- **Size.** The day fields add about 40 bytes to a quote, and `spark` about 230 bytes to a
  snapshot quote: a snapshot of 40 symbols grows by about 10 KB, once per `subscribe`.

### subscribe

Client → server. Example: [`examples/socket/client/subscribe.json`](examples/socket/client/subscribe.json).

| Field | Type | Meaning and constraints |
|---|---|---|
| `type` | `"subscribe"` | |
| `symbols` | string[] | Symbols to add to this connection's subscriptions. 1 to 1,000 items, each matching the symbol format. Duplicates are treated as one |

The server's universe is its 20,000 stocks (see [rest.md](rest.md#which-stocks)): every symbol
of `GET /api/stocks?count=20000`, whatever list the client fetched and whatever `STOCK_COUNT`
says. A server from before this addition knows only the symbols of its `GET /api/stocks`.

The server answers with exactly one [`snapshot`](#snapshot) holding the current quote of each
known symbol in the message, including symbols that were already subscribed. A `subscribe` is
answered the same way while the connection is [paused](#pause). If some symbols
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

Client → server. Examples: [`examples/socket/client/config.json`](examples/socket/client/config.json)
(tick rate only, as every client sent before the stream settings were added) and
[`examples/socket/client/config-stream.json`](examples/socket/client/config-stream.json)
(the stream settings) and
[`examples/socket/client/config-rank.json`](examples/socket/client/config-rank.json) (the stream
and rank settings) and
[`examples/socket/client/config-summary.json`](examples/socket/client/config-summary.json) (every
setting, summary included).

| Field | Type | Meaning and constraints |
|---|---|---|
| `type` | `"config"` | |
| `tickRate` | integer | **Required in every `config`.** Most `quotes` messages per second for this connection, 1 to 60. Other connections are not affected |
| `paused` | boolean | Optional. `true` pauses the stream of this connection, `false` resumes it. See [pause](#pause). Default `false` |
| `rowsPerTick` | integer | Optional. 1 to 100: the percentage of this connection's subscribed symbols each `quotes` batch considers. See [rows per tick](#rows-per-tick). Default `100` |
| `breadth` | integer | Optional. 0 to 20,000: the number of stocks, counted from the start of the universe, that [`breadth`](#breadth) messages count over. `0` turns them off. Default `0` |
| `rankBy` | string | Optional. `"price"`, `"change"`, `"changePercent"` or `"volume"`: the quote field [`rank`](#rank) messages order the stocks by. Default `"price"` |
| `rankCount` | integer | Optional. 0 to 20,000: the number of stocks, counted from the start of the universe, that [`rank`](#rank) messages order. `0` turns them off. Default `0` |
| `summary` | integer | Optional. 0 to 20,000: the number of stocks, counted from the start of the universe, that [`summary`](#summary) messages cover. `0` turns them off. Default `0` |

No answer. Settings apply to this connection only, from the moment the server handles the
`config`: the tick rate from the next batch, the others as described in their sections.

- **All or nothing.** The server checks every field of a `config` before it applies any. If one
  is unusable, the whole message is refused with `invalid_message` and **no** setting changes,
  not even the usable ones: `{"type":"config","tickRate":60,"paused":"yes"}` leaves the tick
  rate as it was.
- **Unusable values:** `tickRate` missing, or not an integer from 1 to 60 (0, 61, 2.5, `"30"`);
  `paused` not `true` or `false` (`"yes"`, `1`, `null`); `rowsPerTick` not an integer from 1 to
  100 (0, 101, 2.5, `"20"`, `null`); `breadth` not an integer from 0 to 20,000 (-1, 20001, 1.5,
  `"1000"`, `null`); `rankBy` not one of `"price"`, `"change"`, `"changePercent"`, `"volume"`
  (`"name"`, `"Price"`, `"Volume"`, `1`, `null`); `rankCount` not an integer from 0 to 20,000
  (-1, 20001, 1.5, `"151"`, `null`); `summary` not an integer from 0 to 20,000 (-1, 20001, 1.5,
  `"151"`, `true`, `null`). A field set to `null` is unusable, not absent.
- **Missing optional fields leave their setting as it is.** `{"type":"config","tickRate":30}`
  on a paused connection with rows per tick 5 keeps it paused, at rows per tick 5, now at tick
  rate 30.
- **Why `tickRate` stays required:** a server from before the stream settings requires it and
  ignores the other fields, so a `config` with all four is accepted by old and new servers
  alike. An old server then does not pause, sends every changed symbol and never sends
  `breadth`. `{"type":"config","paused":true}` is refused with `invalid_message`, and the
  connection is not paused.

**Defaults.** A new connection starts with the tick rate from [`hello`](#hello), not paused,
`rowsPerTick` 100, `breadth` 0, `rankBy` `"price"`, `rankCount` 0 and `summary` 0. With these,
the server behaves exactly as before the stream settings existed, so a client that never sends
them sees no difference. Unlike the tick rate, these defaults are not in `hello`: they are fixed
in version 1. A server from before the rank settings ignores `rankBy` and `rankCount` and never
sends `rank`.

**Older servers and the newest settings.** A server from before `summary` ignores the field (an
unknown field) and never sends [`summary`](#summary); the rest of the `config` applies. A server
from before `"volume"` was added to `rankBy` finds `"volume"` unusable and refuses the whole
`config` with `invalid_message` (all or nothing). The server is deployed before the web app (see
[README.md](README.md#changing-the-contract)), so the web app does not guard against this.

**The web app** sends one `config` with all seven fields whenever a setting changes (several
changes in the same task are sent as one message), and after every reconnect (see
[after a disconnect](#after-a-disconnect)).

### Pause

While a connection is paused (from the moment the server handles a `config` with `paused`
`true` until it handles one with `paused` `false`), the server:

- sends no [`quotes`](#quotes), no [`breadth`](#breadth), no [`rank`](#rank) and no
  [`summary`](#summary) message to it. A batch that falls due while paused is not sent and
  uses no `seq`;
- still answers each `subscribe` with its [`snapshot`](#snapshot) (and `unknown_symbol` or
  `too_many_symbols` errors as usual), handles `unsubscribe` and `config`, and sends
  [`heartbeat`](#heartbeat) and [`error`](#error) messages as usual;
- keeps track of what changed: after the resume, the next batches carry the latest value of
  the changed symbols, as after any wait between batches (subject to
  [rows per tick](#rows-per-tick)).

`seq` counts the `quotes` messages really sent, so it continues without a gap: if the last
`quotes` message before the pause had `seq` 41, the first after the resume has `seq` 42.

Messages the server sent before it handled the `config` may still arrive after the client sent
it: a client that pauses can receive a `quotes`, `breadth`, `rank` or `summary` already on the
way.

Heartbeats keep the connection alive while paused (see [liveness](#liveness)). Pausing is per
connection; it is not kept across a reconnect by the server (the client sends it again).

### Rows per tick

With `rowsPerTick` *P* and *S* subscribed symbols, each `quotes` batch **considers**
*K* = ⌈*P* × *S* / 100⌉ of the subscribed symbols (rounded up, so at least 1 when *S* > 0),
chosen at random, without repetition within a batch and independently for each batch. The batch
sends those of the *K* whose price changed since the server last sent them to this connection.
The other subscribed symbols keep their change for a later batch that considers them.

- At *P* = 100, *K* = *S*: every changed symbol is sent, as before the setting existed.
- 5 % of 20 symbols considers 1 symbol per batch; 50 % of 40 considers 20. A batch never holds
  more than *K* quotes.
- 5 % of 1 symbol considers that symbol in every batch.
- Which symbols a batch considers is the server's choice; clients must not rely on it. On
  average a given symbol is considered once every 100 / *P* batches (every 20 batches at 5 %).
- A batch with no changed symbol among the *K* is not sent and uses no `seq`.

Rows per tick never adds a symbol whose price did not change: every quote in a `quotes`
message is still a change.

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
server can change them without breaking an older web app. `hello` carries no other setting: the
connection also starts not paused, with `rowsPerTick` 100, `breadth` 0, `rankBy` `"price"`,
`rankCount` 0 and `summary` 0 (see [config](#config)).

### snapshot

Server → client, the answer to each `subscribe`. Example:
[`examples/socket/server/snapshot.json`](examples/socket/server/snapshot.json).

| Field | Type | Meaning and constraints |
|---|---|---|
| `type` | `"snapshot"` | |
| `quotes` | [Quote](#quote)[] | The current quote of each known symbol of that `subscribe`, each symbol once. Empty when none was known. Each quote carries `spark` (see [day fields](#day-fields)) |

### quotes

Server → client, at most `tickRate` times per second. Example:
[`examples/socket/server/quotes.json`](examples/socket/server/quotes.json).

| Field | Type | Meaning and constraints |
|---|---|---|
| `type` | `"quotes"` | |
| `seq` | integer | `1` for the first `quotes` message on a connection, then exactly one more for each following `quotes` message on that connection |
| `quotes` | [Quote](#quote)[] | Subscribed symbols whose price changed since the server last sent them (in a `snapshot` or `quotes`), each symbol once, with its latest value only: all of them at the default [rows per tick](#rows-per-tick) (100), otherwise those among the symbols this batch considers. Never empty: when nothing changed, no message is sent. These quotes carry no `spark`: a client keeps the one of the last `snapshot` and moves its last point to each new `price` |

No `quotes` message is sent while the connection is [paused](#pause). Intermediate prices
between two batches are not sent. There is no replay: `seq` lets the
client notice a message it could not use (a gap), not recover it; the next change of each
symbol brings it up to date.

### heartbeat

Server → client, every `heartbeatMs` milliseconds after `hello`, with or without
subscriptions. Example: [`examples/socket/server/heartbeat.json`](examples/socket/server/heartbeat.json).

| Field | Type | Meaning and constraints |
|---|---|---|
| `type` | `"heartbeat"` | |
| `ts` | integer | The server's current time, epoch milliseconds |

Heartbeats are sent whether or not the connection is [paused](#pause).

### breadth

Server → client, only to a connection whose `breadth` setting is above 0 (see
[config](#config)). Example:
[`examples/socket/server/breadth.json`](examples/socket/server/breadth.json).

Market breadth: how many of the first `count` stocks of the universe (the stocks of
`GET /api/stocks?count=<count>`, see [rest.md](rest.md#which-stocks)) are up, down and
unchanged since their reference price, counted at one moment.

| Field | Type | Meaning and constraints |
|---|---|---|
| `type` | `"breadth"` | |
| `count` | integer | The number of stocks counted: the connection's `breadth` setting when the counts were taken, 1 to 20,000 |
| `advancing` | integer | How many of them have a `change` above 0: the `change` a [quote](#quote) of that stock would carry at that moment. 0 or more |
| `declining` | integer | How many have a `change` below 0. 0 or more |
| `unchanged` | integer | How many have a `change` of exactly 0. 0 or more |
| `ts` | integer | Epoch milliseconds when the counts were taken, read from the server's clock |

`advancing` + `declining` + `unchanged` = `count`. The counts cover the stocks, not the
connection's subscriptions: they do not depend on what the connection subscribed to.

When it is sent:

- **On.** After the server handles a `config` that sets `breadth` to a value from 1 to 20,000
  different from the connection's current one (turning it on, or changing the count), the first
  `breadth` with the new `count` is sent within 1 second, then one every 1,000 ms. A `config`
  that leaves `breadth` as it is (the same value, or the field missing) does not restart this.
- **Off.** After the server handles a `config` with `breadth` 0, no more `breadth` messages are
  sent.
- **Paused.** None is sent while the connection is [paused](#pause). After the resume, the next
  one is sent within 1 second, then one every 1,000 ms.
- **Slow client.** A `breadth` that falls due while the connection is over the
  [slow-client threshold](#slow-clients) is skipped; the next one carries the counts of its own
  moment.
- Every `breadth` sent after the server handled a `config` carries that `config`'s value in
  `count` (or a later one's). One sent before may still be on the way: a client that changed or
  turned off its `breadth` can receive one more with the old `count`, and ignores a `breadth`
  whose `count` is not the value it last asked for.

A server from before this addition never sends `breadth`; a client shows that it has no counts
(the web app shows `—`).

### rank

Server → client, only to a connection whose `rankCount` setting is above 0 (see
[config](#config)). Example: [`examples/socket/server/rank.json`](examples/socket/server/rank.json).

The first `count` stocks of the universe (the stocks of `GET /api/stocks?count=<count>`, see
[rest.md](rest.md#which-stocks)) in order of one quote field, taken at one moment. It lets a
client sort a list by a live value without subscribing to every stock.

| Field | Type | Meaning and constraints |
|---|---|---|
| `type` | `"rank"` | |
| `by` | `"price"` \| `"change"` \| `"changePercent"` \| `"volume"` | The field the stocks are ordered by: the connection's `rankBy` setting when the order was taken |
| `count` | integer | The number of stocks ordered: the connection's `rankCount` setting when the order was taken, 1 to 20,000 |
| `symbols` | string[] | Every one of the `count` stocks exactly once, in **ascending** order of `by`. Two stocks with the same value are in symbol order (by UTF-16 code units, as JavaScript compares strings: `BRK.A` before `BRK.B`, `Z` before `ZA`). Each matches the [symbol format](#limits-and-defaults). Length equals `count` |
| `ts` | integer | Epoch milliseconds when the order was taken, read from the server's clock |

- **Values.** A stock's value is the `price`, `change`, `changePercent` or `volume` a
  [quote](#quote) of it would carry at that moment (prices in cents, `changePercent` rounded to
  two decimals, `volume` in whole shares), so two stocks a quote shows as equal are equal here
  too. By `volume`, the order is ascending volume, ties in symbol order, like the other fields.
- **One order, both directions.** There is no descending form: a client that shows high to low
  reads `symbols` from the end. Ties then come in reverse symbol order.
- **Not a subscription.** The order covers the stocks, not the connection's subscriptions, and
  sends no prices: a client still subscribes to the symbols it shows.
- **Size.** About 8 bytes per stock: some 1.2 KB at 151 stocks, 160 KB at 20,000.

When it is sent:

- **On.** After the server handles a `config` that sets `rankCount` to a value from 1 to 20,000
  and changes `rankBy` or `rankCount` (turning it on, changing the size or changing the field),
  the first `rank` with the new settings is sent within 1 second, then one every 1,000 ms. A
  `config` that leaves both as they are does not restart this.
- **Off.** After the server handles a `config` with `rankCount` 0, no more `rank` messages are
  sent.
- **Paused.** None is sent while the connection is [paused](#pause). After the resume, the next
  one is sent within 1 second, then one every 1,000 ms.
- **Slow client.** A `rank` that falls due while the connection is over the
  [slow-client threshold](#slow-clients) is skipped; the next one carries the order of its own
  moment.
- Every `rank` sent after the server handled a `config` carries that `config`'s `rankBy` in `by`
  and its `rankCount` in `count` (or a later one's). One sent before may still be on the way: a
  client that changed or turned off its rank settings can receive one more with the old values,
  and ignores a `rank` whose `by` or `count` is not what it last asked for.

A server from before this addition never sends `rank`; a client keeps the order it has (the web
app keeps the rows where they are). `"volume"` was added later: see
[older servers and the newest settings](#config).

### summary

Server → client, only to a connection whose `summary` setting is above 0 (see
[config](#config)). Example: [`examples/socket/server/summary.json`](examples/socket/server/summary.json)
(made up but consistent: 20 stocks in three sectors).

An overview of the first `count` stocks of the universe (the stocks of
`GET /api/stocks?count=<count>`, see [rest.md](rest.md#which-stocks)), taken at one moment: how
each sector is doing, the biggest movers and the most traded stocks. It lets a client show the
whole list's picture without subscribing to every stock.

| Field | Type | Meaning and constraints |
|---|---|---|
| `type` | `"summary"` | |
| `count` | integer | The number of stocks covered: the connection's `summary` setting when the summary was taken, 1 to 20,000 |
| `sectors` | [SectorSummary](#sectorsummary)[] | One entry per sector that has at least one of the `count` stocks, each sector once. Sorted by `changePercent`, high to low; two sectors with the same `changePercent` in name order (by UTF-16 code units, as JavaScript compares strings). The `count`s of the entries add up to the message's `count` |
| `gainers` | [Mover](#mover)[] | Up to 3 stocks with the highest `changePercent`, among those whose `changePercent` is above 0, highest first. Fewer, or none (`[]`), when fewer stocks are up |
| `losers` | [Mover](#mover)[] | Up to 3 stocks with the lowest `changePercent`, among those whose `changePercent` is below 0, lowest first. Fewer, or none (`[]`), when fewer stocks are down |
| `mostActive` | [Active](#active)[] | The 5 stocks with the highest `volume`, highest first (fewer only when `count` is below 5) |
| `ts` | integer | Epoch milliseconds when the summary was taken, read from the server's clock |

#### SectorSummary

Not a message: one entry of `sectors`.

| Field | Type | Meaning and constraints |
|---|---|---|
| `sector` | string | The sector's name, as the `sector` of [`GET /api/stocks`](rest.md#stock) writes it (`Health Care`). Not a closed list |
| `count` | integer | How many of the `count` stocks are in this sector, 1 or more |
| `advancing` | integer | How many of them have a `change` above 0. 0 or more |
| `declining` | integer | How many have a `change` below 0. 0 or more; `advancing` + `declining` ≤ `count`, the rest are unchanged |
| `changePercent` | number | The average of the `changePercent` of the sector's stocks, rounded to two decimals: `0.42` means +0.42 % |

#### Mover

| Field | Type | Meaning and constraints |
|---|---|---|
| `symbol` | string | The stock's symbol, matching the [symbol format](#limits-and-defaults) |
| `changePercent` | number | Its `changePercent` at that moment, two decimals |

#### Active

| Field | Type | Meaning and constraints |
|---|---|---|
| `symbol` | string | The stock's symbol, matching the [symbol format](#limits-and-defaults) |
| `volume` | integer | Its `volume` at that moment, 0 or more |
| `averageVolume` | integer | Its `averageVolume` from [`GET /api/stocks`](rest.md#stock), above 0, so a client can show "1.2× its average" without the list |

- **Values.** Every value is the one a [quote](#quote) of the stock would carry at that moment
  (`change` in cents, `changePercent` rounded to two decimals, `volume` in whole shares), as for
  [`rank`](#rank) and [`breadth`](#breadth): a sector's `advancing` and `declining` count the
  same stocks `breadth` would count as advancing and declining, and its `changePercent` is the
  average of those rounded values, rounded again.
- **Ties.** Two stocks with the same value are in symbol order (UTF-16 code units) in `gainers`,
  `losers` and `mostActive`. A stock can be in `gainers` or `losers`, and in `mostActive`.
- **Not a subscription.** The summary covers the stocks, not the connection's subscriptions,
  and sends no prices: a client still subscribes to the symbols it shows.
- **Size.** About 1.5 KB with the 11 sectors of today, whatever `count` is.

When it is sent, exactly as for [`breadth`](#breadth):

- **On.** After the server handles a `config` that sets `summary` to a value from 1 to 20,000
  different from the connection's current one (turning it on, or changing the count), the first
  `summary` with the new `count` is sent within 1 second, then one every 1,000 ms. A `config`
  that leaves `summary` as it is (the same value, or the field missing) does not restart this.
- **Off.** After the server handles a `config` with `summary` 0, no more `summary` messages are
  sent.
- **Paused.** None is sent while the connection is [paused](#pause). After the resume, the next
  one is sent within 1 second, then one every 1,000 ms.
- **Slow client.** A `summary` that falls due while the connection is over the
  [slow-client threshold](#slow-clients) is skipped; the next one carries the figures of its
  own moment.
- Every `summary` sent after the server handled a `config` carries that `config`'s value in
  `count` (or a later one's). One sent before may still be on the way: a client that changed or
  turned off its `summary` can receive one more with the old `count`, and ignores a `summary`
  whose `count` is not the value it last asked for.

`breadth` stays its own message: a client that wants both asks for both, and the two need not
be taken at the same moment. A server from before this addition never sends `summary`; a client
shows that it has none (the web app shows `—`).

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
| `invalid_message` | Valid JSON that is not a usable message: not an object; `type` missing or not a string; a known `type` with a missing field or a field of the wrong type; `symbols` empty, longer than 1,000 or with an item not matching the symbol format; in a `config`, `tickRate` missing or not an integer from 1 to 60, `paused` present but not a boolean, `rowsPerTick` present but not an integer from 1 to 100, `breadth` present but not an integer from 0 to 20,000, `rankBy` present but not `"price"`, `"change"`, `"changePercent"` or `"volume"`, `rankCount` present but not an integer from 0 to 20,000, or `summary` present but not an integer from 0 to 20,000 (the whole `config` is then refused, see [config](#config)). Also a binary frame | Stays open |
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
| Tick rate range (`config.tickRate`) | integer, 1 to 60, required in every `config` |
| Paused (`config.paused`) | boolean; a new connection starts not paused |
| Rows per tick (`config.rowsPerTick`) | integer percentage, 1 to 100; default 100. A batch considers ⌈`rowsPerTick` × subscribed / 100⌉ symbols |
| Breadth size (`config.breadth`) | integer, 0 to 20,000; default 0 (no `breadth` messages) |
| `breadth` messages | the first within 1 s of the `config` that set the size (or of a resume), then every 1,000 ms; none while paused or at 0 |
| Rank field (`config.rankBy`) | `"price"`, `"change"`, `"changePercent"` or `"volume"`; default `"price"` |
| Rank size (`config.rankCount`) | integer, 0 to 20,000; default 0 (no `rank` messages) |
| `rank` messages | the first within 1 s of the `config` that changed the field or the size (or of a resume), then every 1,000 ms; none while paused or at 0. About 160 KB at 20,000 stocks |
| Summary size (`config.summary`) | integer, 0 to 20,000; default 0 (no `summary` messages) |
| `summary` messages | the first within 1 s of the `config` that set the size (or of a resume), then every 1,000 ms; none while paused or at 0. About 1.5 KB |
| `summary` lists | `gainers` and `losers` up to 3 each, `mostActive` up to 5 |
| `spark` (snapshot quotes only) | exactly 32 prices, oldest first, the last equal to `price` |
| Heartbeat interval (`hello.heartbeatMs`) | 5,000 ms |
| Universe (symbols a `subscribe` can name) | 20,000 stocks: every symbol of `GET /api/stocks?count=20000` |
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
   `snapshot`, `heartbeat`, `breadth`, `rank`, `summary` and `error` have no `seq`. A new connection starts again
   at 1. A pause does not reset it.
6. A `config` takes effect when the server handles it, in order with the other client
   messages. Everything the server sends after that follows the new settings; messages sent
   before it may still be on the way to the client.

## Slow clients

Before each batch the server checks how much data is still waiting to be sent on the
connection. Above the slow-client threshold it skips that batch instead of queueing it; a
skipped batch uses no `seq`. Because the next batch carries the latest value of every
subscribed symbol that changed since it was last sent (at a [rows per tick](#rows-per-tick)
below 100, of those that batch considers; the others keep their change for a later batch), a
slow client loses only intermediate prices, never the current one, and the server's memory
for it does not grow. Only `quotes` batches, [`breadth`](#breadth), [`rank`](#rank) and
[`summary`](#summary) messages are skipped: `snapshot`, `heartbeat` and `error` are always
sent.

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

Subscriptions, the stream settings (tick rate, pause, rows per tick, breadth, rank, summary),
their timers and `seq` live in the server's memory for one connection only. A new connection
starts with no subscriptions, the [defaults](#config) (the tick rate from `hello`, not paused,
`rowsPerTick` 100, `breadth` 0, `rankBy` `"price"`, `rankCount` 0, `summary` 0) and `seq` 1. After every reconnect, once `hello` has arrived, the client:

1. sends one `config`, if any of its settings differs from those defaults: with its tick rate
   (always, since `tickRate` is required) and its other settings. The web app sends all seven.
   Settings changed while disconnected are sent here, not before `hello`;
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

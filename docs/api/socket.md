# Price socket (protocol version 1)

> **Status: draft.** This is the agreed shape of the protocol (decision 0002). contract-agent
> finalizes every field and adds the examples in feature 1, the market data stream.

## Connecting

One WebSocket per browser tab. The client sends the protocol version it speaks when it
connects (for example as a `v` query parameter); the exact address is set in feature 1.

## Client to server

| `type` | Fields | Meaning |
|---|---|---|
| `subscribe` | `symbols` | Start receiving prices for these symbols. By symbol, never by row index |
| `unsubscribe` | `symbols` | Stop receiving prices for these symbols |
| `config` | `tickRate` | Updates per second for this connection only |

## Server to client

| `type` | Fields | Meaning |
|---|---|---|
| `snapshot` | `quotes` | Sent right after every `subscribe`, with the current price of each new symbol |
| `quotes` | `seq`, `quotes` | Batched price changes at the connection's tick rate; only the latest value per symbol |
| `heartbeat` | `ts` | Sent regularly so the client can notice a dead connection |
| `error` | `code`, `message` | Something the client sent was wrong; the connection stays open unless the version is unsupported |

Subscriptions live in the server's memory for one connection only. After a reconnect the
client sends them again.

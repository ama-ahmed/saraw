# REST API (protocol version 1)

Base address: the server's address (`VITE_API_URL` in the web app). Responses are JSON.

## GET /health

Is the server up?

Response `200`, example [`examples/rest/get-health.json`](examples/rest/get-health.json):

| Field | Type | Meaning |
|---|---|---|
| `status` | `"ok"` | Always `"ok"` when the server answers |

## Coming next

The stock list and price history endpoints are added by the stock list and stock detail
features.

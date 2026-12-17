# deployment Specification

## Purpose

Lets each app be built, configured, started and stopped as its own deployment, on its own
origin, as decision 0011 promises: the server runs from a production build, checks its settings
before it starts and shuts down cleanly, and the web app is built to talk to a server elsewhere.

## Requirements

### Requirement: Server production build
The server SHALL build to plain JavaScript with one command, and its start command SHALL run
that build with Node alone: no TypeScript runner, compiler or other development package is
needed at runtime. The repository's build command SHALL build both apps.

#### Scenario: Build and start
- **GIVEN** a fresh install
- **WHEN** the server is built and then started with `PORT=8280`
- **THEN** `GET /health` on port 8280 answers `200` with `{"status":"ok"}`
- **AND** the started process is `node` running the build output, not a TypeScript runner

#### Scenario: Runtime packages only
- **WHEN** the files the build writes are read
- **THEN** none of them imports a package other than the server's runtime dependencies and
  Node's own modules
- **AND** no test file is part of the build output

#### Scenario: One build command for both apps
- **WHEN** the repository's build command runs
- **THEN** the server's build output and the web app's build output both exist

### Requirement: Settings are checked before the server starts
The server SHALL read `PORT`, `HOST`, `CORS_ORIGIN` and `STOCK_COUNT` before it listens or starts
the simulator. If any is unusable it SHALL print one message naming every unusable setting with
its expected form, print no stack trace, and exit with code 1. Unset settings take their
documented defaults.

#### Scenario: Bad port
- **WHEN** the server starts with `PORT` set to `abc`, `-1`, `65536`, `80.5` or an empty string
- **THEN** it exits with code 1 and its error output names `PORT` and says it must be a whole
  number from 0 to 65535
- **AND** the error output holds no stack trace

#### Scenario: Port 0
- **WHEN** the server starts with `PORT=0`
- **THEN** it listens on a free port and prints the address it listens on

#### Scenario: Empty host
- **WHEN** the server starts with `HOST` set to an empty string or only spaces
- **THEN** it exits with code 1 and its error output names `HOST`

#### Scenario: Several bad settings at once
- **WHEN** the server starts with `PORT=abc`, `CORS_ORIGIN=*` and `STOCK_COUNT=0`
- **THEN** it exits with code 1, and one error output names `PORT`, `CORS_ORIGIN` and
  `STOCK_COUNT`, each with its expected form

#### Scenario: Defaults
- **WHEN** the server reads its settings with none of the four set
- **THEN** they are port 8080, host `127.0.0.1`, no CORS origin and the default universe of 151
  stocks

#### Scenario: Port already in use
- **GIVEN** a server listening on a port
- **WHEN** a second server starts with the same `PORT` and `HOST`
- **THEN** the second exits with code 1, and its error output is one line naming the address it
  could not listen on, with no stack trace

### Requirement: Graceful shutdown
On `SIGTERM` or `SIGINT` the server SHALL stop accepting connections, close every open price
socket with close code 1001, stop the simulator and exit with code 0. A socket still open 2
seconds after its 1001 close SHALL be dropped, so a client that never answers the close does not
hold up the exit. If the shutdown has not finished within 5 seconds, it SHALL exit with code 1.

#### Scenario: Shutdown with clients connected
- **GIVEN** a running server with two price sockets open and subscribed
- **WHEN** the server process receives `SIGTERM`
- **THEN** both sockets are closed by the server with close code 1001
- **AND** the process exits with code 0 within 5 seconds

#### Scenario: Shutdown with no clients
- **GIVEN** a running server with no socket open
- **WHEN** the server process receives `SIGINT`
- **THEN** the process exits with code 0 within 5 seconds

#### Scenario: A client that does not answer the close
- **GIVEN** a running server with one price socket open whose client never answers the close
  handshake
- **WHEN** the server process receives `SIGTERM`
- **THEN** the process exits with code 0 within 5 seconds

#### Scenario: New connections refused while shutting down
- **GIVEN** a server that received `SIGTERM` and has not exited yet
- **WHEN** a client tries to open a price socket
- **THEN** the connection is not accepted

#### Scenario: The web app moves to the next server run
- **GIVEN** the web app shows Markets with a live connection
- **WHEN** the server shuts down and is started again on the same address
- **THEN** the connection state goes to Reconnecting and then back to Live, and prices move
  again without a page reload

### Requirement: The web build checks the server address
Building the web app SHALL stop with an error naming `VITE_API_URL` when it is set to a value that
is not an absolute `http` or `https` address, or that holds a query or a fragment. An unset or
empty value SHALL build a web app that uses its own origin.

#### Scenario: Unusable address
- **WHEN** the web app is built with `VITE_API_URL` set to `api.example.com`, `ftp://example.com`
  or `https://api.example.com/?x=1`
- **THEN** the build fails and its output names `VITE_API_URL` and the expected form, such as
  `https://api.example.com`

#### Scenario: Usable address
- **WHEN** the web app is built with `VITE_API_URL=https://api.example.com/`
- **THEN** the build succeeds

### Requirement: The apps work on separate origins
A web app built with `VITE_API_URL` set to a server on another origin, and served as static
files from its own origin, SHALL load the stock list, receive live prices and show stock pages
from that server when the server's `CORS_ORIGIN` is the web app's origin. A static host that
answers every unknown path with the app's `index.html` SHALL serve deep links.

#### Scenario: Markets across origins
- **GIVEN** the built server on `http://127.0.0.1:8280` with `CORS_ORIGIN=http://127.0.0.1:5280`,
  and the built web app with `VITE_API_URL=http://127.0.0.1:8280` served from
  `http://127.0.0.1:5280`
- **WHEN** the browser opens `http://127.0.0.1:5280/`
- **THEN** the stock list is shown, the connection state becomes Live and a shown price changes
- **AND** the stock list and the prices came from `127.0.0.1:8280`, and the page sent no
  request for `/api` or `/ws` to its own origin

#### Scenario: Deep link across origins
- **GIVEN** the same two deployments
- **WHEN** the browser opens `http://127.0.0.1:5280/stocks/AAPL?range=1W` directly
- **THEN** the page of `AAPL` is shown with the 1W chart drawn

#### Scenario: Origin not allowed
- **GIVEN** the same server, and the same built web app also served from a second origin,
  `http://127.0.0.1:5281`, that is not the server's `CORS_ORIGIN`
- **WHEN** the browser opens `http://127.0.0.1:5281/` with nothing cached
- **THEN** the list shows its "Couldn't load the stock list" error with "Try again"

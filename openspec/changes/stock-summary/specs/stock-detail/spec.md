## MODIFIED Requirements

### Requirement: The page subscribes to its own stock
While the page of a known stock is open it SHALL hold a subscription to that symbol, and
release it when the page is left. A stock is known once its summary or a cached stock list holds
it. The page SHALL NOT subscribe to a symbol whose summary answered 404.

#### Scenario: Deep link subscribes
- **GIVEN** a `live` connection with nothing subscribed
- **WHEN** the page of `AAPL` opens
- **THEN** a `subscribe` holding `AAPL` is sent

#### Scenario: Leaving releases
- **GIVEN** the page of `AAPL` was opened directly and holds the only subscription to `AAPL`
- **WHEN** the app moves to the page of `MSFT`
- **THEN** an `unsubscribe` holding `AAPL` is sent and a `subscribe` holding `MSFT`

#### Scenario: Unknown symbol is not subscribed
- **WHEN** the page of `NOPE` opens and its summary has answered 404
- **THEN** no `subscribe` holding `NOPE` is sent

### Requirement: Offline
While the browser is offline and the history is not loaded, the chart area SHALL say the chart
needs a connection, and the chart SHALL load when the browser is back online, without a
reload. Facts from a cached list and the last known price SHALL still show, and the range cards
SHALL show `—` until the summary loads.

#### Scenario: Offline deep link
- **GIVEN** the stock list loaded once in this browser
- **WHEN** the page of `AAPL` is opened while the browser is offline
- **THEN** "Apple Inc." is shown from the cache, the offline banner is shown, and the chart area
  says "You're offline. The chart will load when your connection is back."
- **WHEN** the browser is back online
- **THEN** the chart is drawn and the cards show their figures

### Requirement: Price panel
Next to the chart the page SHALL show a price panel: the live price and change (as in "Live
price"), the day range (quote `low` to `high`) as a bar marking the price, the volume (the
quote's) and average volume (the stock's), the previous close (price minus change) and the
market cap. Quote figures SHALL show `—` until the first quote; the stock's, until the summary
or a cached list gives them.

#### Scenario: Panel figures
- **GIVEN** the page of `AAPL` and a quote with price `231.04`, change `-0.62`, low `228.68`,
  high `232.10` and volume `22100`, and a summary with average volume `31400` and market cap
  `3480000000000`
- **THEN** the panel shows "Day range" with `$228.68` and `$232.10`, "Volume" `22.1K`, "Average
  volume" `31.4K`, "Previous close" `$231.66` and "Market cap" `$3.48T`

#### Scenario: Before the first quote
- **GIVEN** the connection is still `connecting` and the summary is loaded
- **WHEN** the page of `AAPL` opens
- **THEN** the day range, volume and previous close show `—`, and the average volume and market
  cap are shown

## REMOVED Requirements

### Requirement: Stock facts
**Reason**: The facts now come from the stock's summary, not the stock list.
**Migration**: See "Stock facts from the summary".

### Requirement: Stock not found
**Reason**: Only the server's 404 decides now; the rules about a cached list go.
**Migration**: See "Unknown stock".

### Requirement: Stock list unavailable
**Reason**: The page no longer requests the stock list; its failure case is the summary's.
**Migration**: See "Stock unavailable".

### Requirement: Range returns
**Reason**: The cards' figures now come from the summary, and only the selected history loads.
**Migration**: See "Range returns from the summary" and "Histories on demand".

## ADDED Requirements

### Requirement: Stock facts from the summary
The stock page SHALL show the stock's company name as its main heading, its symbol, its sector
and its letter avatar, taken from the stock's summary (`GET /api/stocks/{symbol}`), and SHALL
NOT request the stock list. While the summary loads, facts from a stock list already cached in
this browser SHALL show at once; with none, placeholders SHALL take their place.

#### Scenario: Facts shown
- **WHEN** the page of `AAPL` opens
- **THEN** the main heading is "Apple Inc.", and `AAPL` and `Technology` are shown
- **AND** no request is made to `GET /api/stocks`

#### Scenario: Slow summary, nothing cached
- **GIVEN** `GET /api/stocks/AAPL` takes 2 seconds to answer and no stock list is cached
- **WHEN** the page of `AAPL` opens
- **THEN** placeholders are shown in place of the name and sector
- **WHEN** the summary arrives
- **THEN** "Apple Inc." and `Technology` are shown

#### Scenario: From Markets
- **GIVEN** Markets has loaded its list
- **WHEN** the user opens the page of `AAPL` from the list and the summary is slow
- **THEN** "Apple Inc." and `Technology` are shown at once, before the summary arrives

### Requirement: Unknown stock
When the summary or the history answers 404, the page SHALL say that no stock has that symbol,
with a link to Markets, and show no price, cards, chart or ticks. A cached stock list SHALL NOT
decide it.

#### Scenario: Unknown symbol
- **WHEN** the browser opens `/stocks/NOPE`
- **THEN** a heading "No stock called NOPE" and a link "Go to Markets" are shown
- **AND** no price, range cards or chart are shown

#### Scenario: Stock missing from the cached list
- **GIVEN** a cached list of 151 stocks
- **WHEN** the browser opens the page of a stock that only the 5,000-stock list holds
- **THEN** the page of that stock is shown, not "No stock called"

### Requirement: Stock unavailable
When the summary cannot be loaded (a network error, or a status other than 2xx and 404) and no
cached stock list holds the symbol, the page SHALL say it couldn't load the stock, with a "Try
again" button that repeats the request. With cached facts the page SHALL stay up, its cards
showing `—`.

#### Scenario: Summary error, then retry
- **GIVEN** `GET /api/stocks/AAPL` answers 500 and no stock list is cached
- **WHEN** the page of `AAPL` opens
- **THEN** "Couldn't load this stock" and a "Try again" button are shown
- **WHEN** the endpoint answers normally again and the user presses "Try again"
- **THEN** the page of `AAPL` is shown

#### Scenario: Summary error with cached facts
- **GIVEN** a cached stock list holding `AAPL`, and `GET /api/stocks/AAPL` answers 500
- **WHEN** the page of `AAPL` opens
- **THEN** "Apple Inc." and the live price are shown and the cards show `—`

### Requirement: Range returns from the summary
Each range card SHALL show the signed change % from the range's first price to the latest
price, and "$low – $high" over the range, the latest price included. First price, low and high
SHALL come from the summary's `ranges`; the selected card SHALL use its loaded history instead,
so it matches the chart heading. A card SHALL show `—` until its figures arrive, and SHALL
still pick its range.

#### Scenario: Returns shown
- **GIVEN** the page of `AAPL`, a `live` connection and the summary loaded
- **THEN** each card shows a signed change % like `+2.35%` and a range like `$219.12 – $238.31`
- **AND** the "Past year" card's change equals the change from the summary's `ranges.1Y.first`
  to the price shown, to two decimals

#### Scenario: Before the summary
- **GIVEN** the summary takes 2 seconds to answer
- **WHEN** the page of `AAPL` opens
- **THEN** the "Past week" card shows `—` for its change and range
- **WHEN** the summary arrives
- **THEN** the card shows its change and range

#### Scenario: Cards follow the price
- **GIVEN** the page of `AAPL` with the summary loaded and a `live` connection
- **WHEN** a new price arrives
- **THEN** the "Past week" card's change is recomputed from that price

#### Scenario: Selected card matches the heading
- **GIVEN** the page of `AAPL` on 1M with the 1M history loaded
- **THEN** the "Past month" card's change and the chart heading's change are the same

### Requirement: Histories on demand
On open the page SHALL request the summary and the selected range's history only. Another
range's history SHALL be requested when its card is picked, and kept in memory as before.

#### Scenario: Two calls on open
- **WHEN** the page of `AAPL` opens on 1D
- **THEN** `GET /api/stocks/AAPL` and the 1D history are requested, and no other history
- **WHEN** the user then picks "Past month"
- **THEN** the 1M history is requested and the chart shows it

import { type APIRequestContext, expect, type Page, type WebSocketRoute } from '@playwright/test';

export const API = 'http://127.0.0.1:8180';
export const STRESS_API = 'http://127.0.0.1:8181';

export interface Stock {
  symbol: string;
  name: string;
  sector: string;
}

export interface Quote {
  symbol: string;
  price: number;
  change: number;
  changePercent: number;
  ts: number;
}

/** The server's own list, the truth the page is compared with. */
export async function fetchStocks(request: APIRequestContext, base = API): Promise<Stock[]> {
  const response = await request.get(`${base}/api/stocks`);
  const body = (await response.json()) as { stocks: Stock[] };
  return body.stocks;
}

/** The order the page uses: plain comparison of the strings. */
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export const bySymbol = (stocks: readonly Stock[]) =>
  [...stocks].sort((a, b) => compare(a.symbol, b.symbol));
export const bySector = (stocks: readonly Stock[], direction: 'asc' | 'desc' = 'asc') =>
  [...stocks].sort(
    (a, b) =>
      (direction === 'asc' ? compare(a.sector, b.sector) : compare(b.sector, a.sector)) ||
      compare(a.symbol, b.symbol),
  );

/** `$1,234.56`, as the page writes a price. */
export const money = (price: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(price);

export interface SentFrame {
  /** `Date.now()` in the test process when the frame arrived. */
  at: number;
  /** Which socket connection of the page sent it, from 1. */
  connection: number;
  message: {
    type: string;
    symbols?: string[];
    tickRate?: number;
    paused?: boolean;
    rowsPerTick?: number;
    breadth?: number;
    rankBy?: string;
    rankCount?: number;
    summary?: number;
  };
}

/** A `summary` message of the socket. */
export interface SummaryPayload {
  type: 'summary';
  count: number;
  sectors: Array<{
    sector: string;
    count: number;
    advancing: number;
    declining: number;
    changePercent: number;
  }>;
  gainers: Array<{ symbol: string; changePercent: number }>;
  losers: Array<{ symbol: string; changePercent: number }>;
  mostActive: Array<{ symbol: string; volume: number; averageVolume: number }>;
  ts: number;
}

export interface ReceivedFrame {
  /** `Date.now()` in the test process when the frame reached the page. */
  at: number;
  connection: number;
  type: string;
  /** `count` of a `breadth` message. */
  count?: number;
  advancing?: number;
  declining?: number;
  /** Symbols of a `quotes` or `snapshot` message. */
  symbols?: string[];
  /** `by` of a `rank` message (its `count` is in `count`). */
  by?: string;
  /** `symbols` of a `rank` message: ascending order of `by`. */
  rankSymbols?: string[];
}

type Mode = 'proxy' | 'hold' | 'refuse-version';

/**
 * Sits between the page and the real server (`routeWebSocket`), records what the page sends and
 * what it receives, and can drop the connection, keep new ones from opening, or answer them
 * the way a server that does not speak the page's version would.
 */
export class SocketSpy {
  readonly sent: SentFrame[] = [];
  /** What reached the page, by type. */
  readonly received: ReceivedFrame[] = [];
  readonly lastQuote = new Map<string, Quote>();
  /** Every `summary` message that reached the page, in order. */
  readonly summaries: SummaryPayload[] = [];
  connections = 0;
  receivedFrames = 0;
  mode: Mode = 'proxy';
  /** While true, `snapshot` and `quotes` messages reach the spy's server side but not the page. */
  holdPrices = false;
  /** While true, `breadth` messages never reach the page (a server that does not send them). */
  holdBreadth = false;
  /** While true, `summary` messages never reach the page (a server that does not send them). */
  holdSummary = false;
  private live: WebSocketRoute[] = [];
  private held: WebSocketRoute[] = [];

  /** Symbols the page has subscribed on one connection (the latest by default). */
  subscribed(connection = this.connections): string[] {
    const symbols = new Set<string>();
    for (const frame of this.sent) {
      if (frame.connection !== connection) continue;
      if (frame.message.type === 'subscribe')
        for (const s of frame.message.symbols ?? []) symbols.add(s);
      if (frame.message.type === 'unsubscribe') {
        for (const s of frame.message.symbols ?? []) symbols.delete(s);
      }
    }
    return [...symbols];
  }

  /** Frames of one type that reached the page, optionally only those after `since`. */
  receivedOfType(type: string, since = 0, connection = this.connections): ReceivedFrame[] {
    return this.received.filter(
      (f) => f.connection === connection && f.type === type && f.at >= since,
    );
  }

  framesOfType(type: string, connection = this.connections): SentFrame[] {
    return this.sent.filter((f) => f.connection === connection && f.message.type === type);
  }

  /** The server closes every open socket. */
  drop(): void {
    for (const route of this.live.splice(0)) route.close({ code: 1012, reason: 'restart' });
  }

  /** New connections stay open but never get a `hello`; the old ones are closed. */
  holdNewConnections(): void {
    this.mode = 'hold';
  }

  /** Lets connections through again and closes the held ones, so the page retries. */
  release(): void {
    this.mode = 'proxy';
    for (const route of this.held.splice(0)) route.close({ code: 1012, reason: 'retry' });
  }

  async attach(page: Page): Promise<void> {
    await page.routeWebSocket(/\/ws\?v=1$/, (route) => {
      const connection = ++this.connections;
      if (this.mode === 'hold') {
        this.held.push(route);
        return;
      }
      if (this.mode === 'refuse-version') {
        route.send(
          JSON.stringify({
            type: 'error',
            code: 'unsupported_version',
            message: 'Unsupported protocol version',
          }),
        );
        route.close({ code: 4000, reason: 'unsupported_version' });
        return;
      }
      const server = route.connectToServer();
      this.live.push(route);
      route.onMessage((raw) => {
        try {
          this.sent.push({ at: Date.now(), connection, message: JSON.parse(String(raw)) });
        } catch {
          // not JSON: nothing to record
        }
        server.send(raw);
      });
      server.onMessage((raw) => {
        this.receivedFrames++;
        // Only what reaches the page counts as received by it.
        if (!this.live.includes(route)) return;
        let message: {
          type?: string;
          quotes?: Quote[];
          count?: number;
          advancing?: number;
          declining?: number;
          by?: string;
          symbols?: string[];
          sectors?: SummaryPayload['sectors'];
        } = {};
        try {
          message = JSON.parse(String(raw));
        } catch {
          // not JSON: forwarded as it is
        }
        const isPrices = message.type === 'quotes' || message.type === 'snapshot';
        if (isPrices && this.holdPrices) return;
        if (message.type === 'breadth' && this.holdBreadth) return;
        if (message.type === 'summary' && this.holdSummary) return;
        this.received.push({
          at: Date.now(),
          connection,
          type: message.type ?? '',
          count: message.count,
          advancing: message.advancing,
          declining: message.declining,
          symbols: message.quotes?.map((q) => q.symbol),
          by: message.type === 'rank' ? message.by : undefined,
          rankSymbols: message.type === 'rank' ? message.symbols : undefined,
        });
        for (const quote of message.quotes ?? []) this.lastQuote.set(quote.symbol, quote);
        if (message.type === 'summary') this.summaries.push(JSON.parse(String(raw)));
        route.send(raw);
      });
      route.onClose((code, reason) => {
        this.live = this.live.filter((r) => r !== route);
        server.close({ code: code === 1005 ? 1000 : code, reason });
      });
      server.onClose((code, reason) => {
        this.live = this.live.filter((r) => r !== route);
        route.close({ code: code === 1005 ? 1000 : code, reason });
      });
    });
  }
}

export async function spyOnSocket(page: Page, mode: Mode = 'proxy'): Promise<SocketSpy> {
  const spy = new SocketSpy();
  spy.mode = mode;
  await spy.attach(page);
  return spy;
}

/** Answers `GET /api/stocks` (any size) with this body, optionally after `until` settles. */
export async function stubStocks(
  page: Page,
  respond: (route: import('@playwright/test').Route) => Promise<void> | void,
): Promise<void> {
  await page.route(STOCKS_URL, respond);
}

export const CACHE_KEY = 'mini-trading-app:stocks';

/** Rows that exist in the page, for the desktop table or the phone cards. */
export const stockRows = (page: Page) =>
  page.locator('tbody tr[aria-rowindex], ul[aria-label="Stocks"] > li');

export interface HistoryBody {
  symbol: string;
  range: string;
  intervalMs: number;
  points: Array<{ ts: number; price: number }>;
}

/** The server's own history, the truth the chart and its text are compared with. */
export async function fetchHistory(
  request: APIRequestContext,
  symbol: string,
  range: string,
  base = API,
): Promise<HistoryBody> {
  const response = await request.get(`${base}/api/stocks/${symbol}/history?range=${range}`);
  return (await response.json()) as HistoryBody;
}

/** A matcher for the history requests of one stock. */
export const historyUrl = (symbol: string) =>
  new RegExp(`/api/stocks/${symbol.replace('.', '\\.')}/history`);

/** A matcher for one stock's summary, `GET /api/stocks/{symbol}` (not its history). */
export const summaryUrl = (symbol: string) =>
  new RegExp(`/api/stocks/${symbol.replace('.', '\\.')}(\\?|$)`);

/** The connection chip. The app also holds one hidden live region (`role="status"`) for the watchlist. */
export const connectionChip = (page: Page) => page.locator('[role="status"]:not([data-announcer])');

/** The one polite live region that announces watchlist changes. */
export const announcer = (page: Page) => page.locator('[role="status"][data-announcer]');

/** `GET /api/stocks` with or without a query (the page asks `?count=N`), never a stock's history. */
export const STOCKS_URL = /\/api\/stocks(\?|$)/;

/** One value of the toolbar's stats readout: `fps`, `p95`, `cells/s` or `msg/s`. */
export const readout = (page: Page, label: 'fps' | 'p95' | 'cells/s' | 'msg/s') =>
  page
    .locator('dl > div')
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator('dd');

/** The number in a readout value (`1,234` or `3.2 ms`), or NaN while it shows `—`. */
export async function readoutNumber(
  page: Page,
  label: 'fps' | 'p95' | 'cells/s' | 'msg/s',
): Promise<number> {
  const text = (await readout(page, label).innerText()).replace(/,/g, '');
  return Number.parseFloat(text);
}

// --- the table box, the stream settings panel --------------------------------------------------

/** The box the table scrolls in on desktop (640 px and wider). A phone has none. */
export const tableBox = (page: Page) => page.locator('section[aria-label="Stock list"]');

/**
 * Scrolls what scrolls the list: the table box on desktop, the page on a phone. Resolves once
 * the scroll has been applied.
 */
export async function scrollListTo(page: Page, top: number): Promise<void> {
  await page.evaluate((y) => {
    const box = document.querySelector('section[aria-label="Stock list"]');
    if (box) box.scrollTo(0, y);
    else window.scrollTo(0, y);
  }, top);
}

/** Where the list is scrolled to: the table box on desktop, the page on a phone. */
export const listScrollTop = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const box = document.querySelector('section[aria-label="Stock list"]');
    return box ? box.scrollTop : window.scrollY;
  });

/** The "Stream settings" button of the Markets header (its name carries the current values). */
export const settingsButton = (page: Page) =>
  page.getByRole('button', { name: /^Stream settings/ });

/** The panel the button opens. */
export const settingsPanel = (page: Page) => page.getByRole('dialog', { name: 'Stream settings' });

/** The Stocks select, Rows per tick and Updates per second groups: they live in the panel. */
export const stocksSelect = (page: Page) =>
  settingsPanel(page).getByRole('combobox', { name: 'Stocks', exact: true });
export const rowsOption = (page: Page, percent: number) =>
  settingsPanel(page)
    .getByRole('group', { name: 'Rows per tick' })
    .getByRole('button', { name: `${percent}%`, exact: true });
export const tickOption = (page: Page, rate: number) =>
  settingsPanel(page)
    .getByRole('group', { name: 'Updates per second' })
    .getByRole('button', { name: String(rate), exact: true });

export async function openSettings(page: Page): Promise<void> {
  if (await settingsPanel(page).isVisible()) return;
  await settingsButton(page).click();
  await settingsPanel(page).waitFor();
  // Let the slide-in finish, so positions and sizes read from the panel are final.
  await settingsPanel(page).evaluate((el) =>
    Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))),
  );
}

export async function closeSettings(page: Page): Promise<void> {
  if (!(await settingsPanel(page).isVisible())) return;
  await page.keyboard.press('Escape');
  await settingsPanel(page).waitFor({ state: 'hidden' });
}

/** Picks a stock count in the panel and closes it. */
export async function chooseStocks(page: Page, value: string): Promise<void> {
  await openSettings(page);
  await stocksSelect(page).selectOption(value);
  await closeSettings(page);
}

/** Picks an Updates per second option in the panel and closes it. */
export async function chooseRate(page: Page, rate: number): Promise<void> {
  await openSettings(page);
  await tickOption(page, rate).click();
  await closeSettings(page);
}

/** Picks a Rows per tick option in the panel and closes it. */
export async function chooseRows(page: Page, percent: number): Promise<void> {
  await openSettings(page);
  await rowsOption(page, percent).click();
  await closeSettings(page);
}

/** Opens the panel, checks the Stocks select shows `value`, closes the panel. */
export async function expectStocks(page: Page, value: string): Promise<void> {
  await openSettings(page);
  await expect(stocksSelect(page)).toHaveValue(value);
  await closeSettings(page);
}

/** The summary and the sector tiles start folded away (what "Hide summary" keeps). */
export async function startWithSummaryHidden(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('markets.summaryHidden', '1'));
}

// --- a raw socket client, for the protocol checks ---------------------------------------------

export const WS_URL = 'ws://127.0.0.1:8180/ws?v=1';

export type WireMessage = Record<string, unknown> & { type: string };

/** A WebSocket client of the real server (Node's global `WebSocket`) that records what arrives. */
export class RawSocket {
  readonly messages: Array<WireMessage & { at: number }> = [];
  private constructor(private readonly socket: WebSocket) {
    socket.addEventListener('message', (event) => {
      this.messages.push({ ...JSON.parse(String(event.data)), at: Date.now() });
    });
  }

  static async connect(url = WS_URL): Promise<RawSocket> {
    const socket = new WebSocket(url);
    const client = new RawSocket(socket);
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve());
      socket.addEventListener('error', () => reject(new Error(`cannot connect to ${url}`)));
    });
    await expect.poll(() => client.ofType('hello').length).toBe(1);
    return client;
  }

  send(message: Record<string, unknown>): void {
    this.socket.send(JSON.stringify(message));
  }

  ofType(type: string, since = 0): Array<WireMessage & { at: number }> {
    return this.messages.filter((m) => m.type === type && m.at >= since);
  }

  close(): void {
    this.socket.close();
  }
}

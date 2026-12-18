import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  API,
  bySector,
  bySymbol,
  CACHE_KEY,
  connectionChip,
  fetchStocks,
  money,
  readoutNumber,
  openSettings,
  scrollListTo,
  listScrollTop,
  type SocketSpy,
  STOCKS_URL,
  type Stock,
  settingsButton,
  spyOnSocket,
  startWithSummaryHidden,
  tableBox,
  tickOption,
} from './support.ts';

// Scenarios of openspec/changes/stock-list/specs/stock-list that need a browser. Each test
// names the requirement it covers. Everything runs against the real server on 8180 (default
// universe, 151 stocks) and the dev server on 5180; `page.route` and `routeWebSocket` change
// only what the page sees.

const count = (n: number) => n.toLocaleString('en-US');
const stocksText = (n: number) => new RegExp(`^${count(n)} stocks?$`);
const PRICE = /^\$[\d,]+\.\d{2}$/;

const chip = connectionChip;
const search = (page: Page) => page.getByRole('textbox', { name: 'Search stocks' });
const rows = (page: Page) => page.locator('tbody tr[aria-rowindex], ul[aria-label="Stocks"] > li');
const loadError = (page: Page) => page.getByText("Couldn't load the stock list");
const tickButton = tickOption;

/** The symbols of the first `n` rendered rows, in page order. */
async function symbolsOfRows(page: Page, n = 1000): Promise<string[]> {
  const all = await page.evaluate(() =>
    [...document.querySelectorAll('tbody tr[aria-rowindex], ul[aria-label="Stocks"] > li')].map(
      (row) => row.querySelector('span.truncate')?.textContent ?? '',
    ),
  );
  return all.slice(0, n);
}

/** Rows that overlap the viewport, with their position in the list. */
async function visibleRows(page: Page): Promise<Array<{ index: number; symbol: string }>> {
  return page.evaluate(() => {
    const found: Array<{ index: number; symbol: string }> = [];
    const box = document.querySelector('section[aria-label="Stock list"]');
    const bounds = box ? box.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
    const top = bounds.top + (document.querySelector('thead')?.getBoundingClientRect().height ?? 0);
    for (const row of document.querySelectorAll(
      'tbody tr[aria-rowindex], ul[aria-label="Stocks"] > li',
    )) {
      const rect = row.getBoundingClientRect();
      if (rect.bottom <= top || rect.top >= bounds.bottom) continue;
      const index = row.hasAttribute('aria-rowindex')
        ? Number(row.getAttribute('aria-rowindex')) - 2
        : Number(row.getAttribute('aria-posinset')) - 1;
      found.push({ index, symbol: row.querySelector('span.truncate')?.textContent ?? '' });
    }
    return found;
  });
}

/**
 * 'ok' when the symbols subscribed for the list are one run of rows in display order.
 * 'exact': the run is the rows on screen plus as many rows again above and below. Rows on
 * screen exclude those under the content above the list and under the sticky table header, so
 * they are computed from the page: the list body's position, the header height, the row height.
 * 'covers' (after a fast scroll, when the page keeps the window it set a moment earlier): the
 * run holds every row on screen and numbers at most three screens of rows (the window keeps its
 * place while the visible rows stay inside it, so it can reach two screens past them on one side).
 */
async function windowProblem(
  page: Page,
  spy: SocketSpy,
  order: readonly string[],
  mode: 'exact' | 'covers' = 'exact',
) {
  const geometry = await page.evaluate(() => {
    const body = document.querySelector('tbody, ul[aria-label="Stocks"]');
    const row = document.querySelector('tbody tr[aria-rowindex], ul[aria-label="Stocks"] > li');
    if (!body || !row) return null;
    const head = document.querySelector('thead');
    // On desktop the table box scrolls (positions are inside it); on a phone the page does.
    const box = document.querySelector('section[aria-label="Stock list"]');
    return {
      top: box
        ? body.getBoundingClientRect().top -
          box.getBoundingClientRect().top -
          box.clientTop +
          box.scrollTop
        : body.getBoundingClientRect().top + window.scrollY,
      rowHeight: row.getBoundingClientRect().height,
      sticky: head ? head.getBoundingClientRect().height : 0,
      scrollY: box ? box.scrollTop : window.scrollY,
      height: box ? box.clientHeight : window.innerHeight,
    };
  });
  if (!geometry) return 'no list';
  const { top, rowHeight, sticky, scrollY, height } = geometry;
  const first = Math.max(0, Math.floor((scrollY + sticky - top) / rowHeight));
  const last = Math.min(order.length - 1, Math.ceil((scrollY + height - top) / rowHeight) - 1);
  const screen = last - first + 1;
  const start = Math.max(0, first - screen);
  const end = Math.min(order.length - 1, last + screen);
  const have = spy
    .subscribed()
    .map((symbol) => order.indexOf(symbol))
    .sort((a, b) => a - b);
  if (have.length === 0) return 'nothing subscribed';
  const lo = have[0] as number;
  const hi = have.at(-1) as number;
  const contiguous = hi - lo + 1 === have.length;
  const ok =
    mode === 'exact'
      ? contiguous && lo === start && hi === end
      : contiguous && lo <= first && hi >= last && have.length <= 3 * screen;
  if (ok) return 'ok';
  return `${mode}: on screen ${first}-${last}, wanted ${start}-${end}, subscribed ${lo}-${hi} (${have.length} symbols, contiguous: ${contiguous})`;
}

async function waitForRows(page: Page) {
  await expect(rows(page).first()).toBeVisible();
}

async function waitForPrices(page: Page) {
  await expect(page.getByRole('cell', { name: PRICE }).first()).toBeVisible();
}

async function waitForCache(page: Page) {
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key) !== null, CACHE_KEY), {
      timeout: 10_000,
    })
    .toBe(true);
}

/** The server's first 5,000 stocks, the list `/?stocks=5000` shows. */
async function fetchStressList(request: Parameters<typeof fetchStocks>[0]) {
  const response = await request.get(`${API}/api/stocks?count=5000`);
  return ((await response.json()) as { stocks: Stock[] }).stocks;
}

// ---------------------------------------------------------------------------------------------

test.describe('Stocks come from the server list', () => {
  test('list loads with the count of the response, sorted by symbol', async ({ page, request }) => {
    const stocks = await fetchStocks(request);
    await page.goto('/');
    await expect(page.getByText(stocksText(stocks.length))).toBeVisible();
    await waitForRows(page);
    const expected = bySymbol(stocks)
      .slice(0, 6)
      .map((s) => s.symbol);
    expect(await symbolsOfRows(page, 6)).toEqual(expected);
    await expect(page.getByRole('columnheader', { name: 'Symbol' })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
  });

  test('invalid entries are skipped and counted out', async ({ page }) => {
    await page.route(STOCKS_URL, (route) =>
      route.fulfill({
        json: {
          stocks: [
            { symbol: 'AAPL', name: 'Apple Inc.', sector: 'Technology' },
            { symbol: 'aapl', name: 'Lower case', sector: 'Technology' },
            { symbol: 'MSFT', name: 'Microsoft Corp.', sector: 'Technology' },
          ],
        },
      }),
    );
    await page.goto('/');
    await expect(page.getByText('2 stocks', { exact: true })).toBeVisible();
    expect(await symbolsOfRows(page)).toEqual(['AAPL', 'MSFT']);
    await expect(page.getByRole('row', { name: /aapl/ })).toHaveCount(0);
  });

  test('an unusable response shows the load error', async ({ page }) => {
    await page.route(STOCKS_URL, (route) => route.fulfill({ json: { items: [] } }));
    await page.goto('/');
    await expect(loadError(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  });
});

test.describe('Loading state', () => {
  test('placeholders and aria-busy while the list is slow, then rows', async ({ page }) => {
    await page.route(STOCKS_URL, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      await route.continue();
    });
    await page.goto('/');
    await expect(page.getByTestId('list-skeleton')).toBeVisible();
    await expect(page.getByText('Loading stocks', { exact: true })).toBeVisible();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(1);
    await expect(rows(page)).toHaveCount(0);

    await waitForRows(page);
    await expect(page.getByTestId('list-skeleton')).toHaveCount(0);
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  });
});

test.describe('List failed to load', () => {
  test('a server error, then Try again shows the rows; the chip keeps working', async ({
    page,
  }) => {
    let failing = true;
    await page.route(STOCKS_URL, (route) =>
      failing ? route.fulfill({ status: 500, body: '{}' }) : route.continue(),
    );
    await page.goto('/');
    await expect(loadError(page)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(chip(page)).toHaveText('Live');
    await expect(search(page)).toBeEditable();

    failing = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await waitForRows(page);
    await expect(loadError(page)).toHaveCount(0);
  });

  test('offline before the list ever loaded shows the banner and the error', async ({
    page,
    context,
  }) => {
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    await page.route(STOCKS_URL, async (route) => {
      await gate;
      await route.abort('internetdisconnected');
    });
    await page.goto('/');
    await expect(page.getByTestId('list-skeleton')).toBeVisible();
    await context.setOffline(true);
    open();
    await expect(page.getByText("You're offline.")).toBeVisible();
    await expect(loadError(page)).toBeVisible({ timeout: 15_000 });
  });
});

test.describe('The list is cached, prices are not', () => {
  test('a reload while the browser is offline shows the cached rows and the banner', async ({
    page,
  }) => {
    // A real offline reload cannot fetch the page itself, so the second load starts with the
    // browser saying it is offline and the list request failing.
    await page.goto('/');
    await waitForRows(page);
    await waitForCache(page);

    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false });
    });
    await page.route(STOCKS_URL, (route) => route.abort('internetdisconnected'));
    await page.reload();

    await expect(rows(page).first()).toBeVisible({ timeout: 2000 });
    await expect(page.getByText("You're offline.")).toBeVisible();
    await expect(chip(page)).toHaveText('Offline');
    await expect(loadError(page)).toHaveCount(0);
  });

  test('a changed server list replaces the cached one without a reload', async ({
    page,
    request,
  }) => {
    const first = await fetchStocks(request);
    await page.goto('/');
    await expect(page.getByText(stocksText(first.length))).toBeVisible();
    await waitForCache(page);

    // The page asks for `count=151`, so the changed list is served by interception: the same
    // stocks, with the name of the first one different.
    const firstSymbol = bySymbol(first)[0]?.symbol ?? '';
    const renamed = first.map((stock) =>
      stock.symbol === firstSymbol ? { ...stock, name: 'Renamed By The Server Inc.' } : stock,
    );
    const shownName = (page: Page) =>
      page.locator('tbody tr[aria-rowindex]').filter({ hasText: firstSymbol }).first();
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    await page.route(STOCKS_URL, async (route) => {
      await gate;
      await route.fulfill({ json: { stocks: renamed } });
    });
    await page.reload();
    await expect(page.getByText(stocksText(first.length))).toBeVisible();
    await waitForRows(page);
    await expect(shownName(page)).not.toContainText('Renamed By The Server');
    open();
    await expect(shownName(page)).toContainText('Renamed By The Server');
  });

  test('a cache written by another app version is ignored', async ({ page }) => {
    await page.goto('/');
    await waitForRows(page);
    await waitForCache(page);
    await page.evaluate((key) => {
      const stored = JSON.parse(localStorage.getItem(key) ?? '{}');
      stored.buster = 'some-other-version';
      localStorage.setItem(key, JSON.stringify(stored));
    }, CACHE_KEY);

    await page.route(STOCKS_URL, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      await route.continue();
    });
    await page.reload();
    await expect(page.getByTestId('list-skeleton')).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
    await waitForRows(page);
    await expect(page.getByTestId('list-skeleton')).toHaveCount(0);
  });

  test('a cached list with no valid stock shows placeholders, never "No stocks to show"', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForRows(page);
    await waitForCache(page);
    await page.route(STOCKS_URL, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      await route.continue();
    });
    for (const data of [[], [null, { symbol: 1 }, 'x']]) {
      await page.evaluate(
        ([key, value]) => {
          const stored = JSON.parse(localStorage.getItem(key as string) ?? '{}');
          stored.clientState.queries[0].state.data = value;
          localStorage.setItem(key as string, JSON.stringify(stored));
        },
        [CACHE_KEY, data],
      );
      await page.reload();
      await expect(page.getByTestId('list-skeleton')).toBeVisible();
      await expect(rows(page)).toHaveCount(0);
      await expect(page.getByText('No stocks to show')).toHaveCount(0);
      await waitForRows(page);
      await expect(page.getByTestId('list-skeleton')).toHaveCount(0);
      await expect(page.getByText('No stocks to show')).toHaveCount(0);
      await waitForCache(page);
    }
  });

  test('no stored value holds a price, change or change percent', async ({ page }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await waitForPrices(page);
    await waitForCache(page);
    // About five seconds of live prices at the default rate, counted in server messages.
    await expect.poll(() => spy.receivedFrames, { timeout: 15_000 }).toBeGreaterThan(40);
    const stored = await page.evaluate(() => ({
      local: Object.fromEntries(Object.entries(localStorage)),
      session: Object.fromEntries(Object.entries(sessionStorage)),
    }));
    expect(Object.keys(stored.local)).toContain(CACHE_KEY);
    for (const value of [...Object.values(stored.local), ...Object.values(stored.session)]) {
      expect(value).not.toMatch(/"(price|change|changePercent)"/);
    }
  });
});

test.describe('Live price per visible row', () => {
  test('prices arrive for the visible rows', async ({ page }) => {
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await waitForRows(page);
    const visible = await visibleRows(page);
    expect(visible.length).toBeGreaterThan(5);
    // Each visible row, not a sample of them.
    for (const { symbol } of visible) {
      const row = page.getByRole('row', { name: new RegExp(`^${symbol} `) });
      await expect(row.getByRole('cell').nth(2)).toHaveText(PRICE);
    }
  });

  test('rows show an em dash while the connection is still connecting', async ({ page }) => {
    await spyOnSocket(page, 'hold');
    await page.goto('/');
    await waitForRows(page);
    await expect(chip(page)).toHaveText('Connecting');
    const total = await rows(page).count();
    expect(total).toBeGreaterThan(5);
    for (let i = 0; i < total; i++) {
      const row = rows(page).nth(i);
      await expect(row.getByRole('cell').nth(2)).toHaveText('—');
      await expect(row.getByRole('cell').nth(3)).toHaveText('—');
      await expect(row.getByRole('cell').nth(4)).toHaveText('—');
    }
  });

  test('a row returning into view shows its last price before any new price arrives', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await waitForPrices(page);
    const aapl = page
      .getByRole('row', { name: /^AAPL / })
      .getByRole('cell')
      .nth(2);
    await expect(aapl).toHaveText(PRICE);

    await scrollListTo(page, 60 * 100);
    await expect.poll(() => spy.subscribed().includes('AAPL')).toBe(false);
    await expect(page.getByRole('row', { name: /^AAPL / })).toHaveCount(0);
    // From here nothing new reaches the page, so the last quote it received is fixed.
    spy.holdPrices = true;
    const last = spy.lastQuote.get('AAPL');
    expect(last).toBeDefined();

    await scrollListTo(page, 0);
    await expect.poll(() => spy.subscribed().includes('AAPL')).toBe(true);
    await expect(aapl).toHaveText(PRICE);
    // Nothing new reaches the page, yet the row shows the last quote it received.
    await expect(aapl).toHaveText(money(last?.price ?? 0));
  });
});

test.describe('The restored cache is checked, and storage may be blocked', () => {
  /** Loads once for real, then rewrites the stored list with `edit` (same app version). */
  async function rewriteCache(page: Page, edit: (data: unknown) => unknown) {
    await page.goto('/');
    await waitForRows(page);
    await waitForCache(page);
    const stored = await page.evaluate((key) => localStorage.getItem(key) ?? '', CACHE_KEY);
    const parsed = JSON.parse(stored);
    const query = parsed.clientState.queries.find(
      (q: { queryKey: string[] }) => q.queryKey[0] === 'stocks',
    );
    query.state.data = edit(query.state.data);
    await page.evaluate(
      ([key, text]) => localStorage.setItem(key as string, text as string),
      [CACHE_KEY, JSON.stringify(parsed)],
    );
  }

  test('Damaged cache entry: 150 rows at once, no error, then the fetched list replaces them', async ({
    page,
    request,
  }) => {
    const server = await fetchStocks(request);
    await rewriteCache(page, (data) => {
      const list = [...(data as unknown[])];
      list[5] = null;
      return list;
    });

    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    await page.route(STOCKS_URL, async (route) => {
      await gate;
      await route.continue();
    });
    await page.reload();
    await expect(page.getByText(stocksText(server.length - 1))).toBeVisible();
    await waitForRows(page);
    await expect(loadError(page)).toHaveCount(0);
    open();
    await expect(page.getByText(stocksText(server.length))).toBeVisible();
    await expect(loadError(page)).toHaveCount(0);
  });

  test('Unreadable cache: placeholders until the 2 s response, then the rows', async ({ page }) => {
    await rewriteCache(page, () => ({ not: 'an array' }));
    await page.route(STOCKS_URL, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      await route.continue();
    });
    await page.reload();
    await expect(page.getByTestId('list-skeleton')).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
    await expect(loadError(page)).toHaveCount(0);
    await waitForRows(page);
    await expect(page.getByTestId('list-skeleton')).toHaveCount(0);
  });

  test('Storage blocked: rows with live prices, the readout shows values and Pause pauses', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      for (const name of ['localStorage', 'sessionStorage']) {
        Object.defineProperty(window, name, {
          configurable: true,
          get() {
            throw new DOMException('The operation is insecure.', 'SecurityError');
          },
        });
      }
    });
    await page.goto('/');
    await waitForRows(page);
    await waitForPrices(page);
    await expect(chip(page)).toHaveText('Live');
    await expect(loadError(page)).toHaveCount(0);

    // The stats readout shows values: its message count rises above 0 within a few seconds.
    await expect.poll(() => readoutNumber(page, 'msg/s'), { timeout: 5000 }).toBeGreaterThan(0);
    // "Pause" pauses the stream: the button reads "Resume" and the connection stays Live.
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
    await expect(chip(page)).toHaveText('Live');
  });
});

test.describe('Up and down shown three ways', () => {
  // A stand-in server sends fixed quotes, so every case is exact and repeatable.
  const QUOTES: Record<string, { price: number; change: number; changePercent: number }> = {
    AAPL: { price: 231.04, change: 1.24, changePercent: 0.54 },
    ABBV: { price: 180.5, change: -2.13, changePercent: -0.51 },
    ABNB: { price: 129.9, change: 0, changePercent: 0 },
    // A small fall on a high price: the change is not zero, the percent rounds to zero.
    ABT: { price: 114.9, change: -0.01, changePercent: -0.004 },
  };

  async function showFixedQuotes(page: Page) {
    await page.routeWebSocket(/\/ws\?v=1$/, (route) => {
      route.send(JSON.stringify({ type: 'hello', version: 1, tickRate: 10, heartbeatMs: 5000 }));
      route.onMessage((raw) => {
        const message = JSON.parse(String(raw)) as { type: string; symbols?: string[] };
        if (message.type !== 'subscribe') return;
        const quotes = (message.symbols ?? [])
          .filter((symbol) => QUOTES[symbol])
          .map((symbol) => ({ symbol, ...QUOTES[symbol], ts: Date.now() }));
        route.send(JSON.stringify({ type: 'snapshot', quotes }));
      });
    });
    await page.goto('/');
    await expect(
      page
        .getByRole('row', { name: /^AAPL / })
        .getByRole('cell')
        .nth(2),
    ).toHaveText('$231.04');
  }

  /** What the change and the change percent cells of a row show: text, icon, color class. */
  async function cellsOf(page: Page, symbol: string) {
    return page
      .getByRole('row', { name: new RegExp(`^${symbol} `) })
      .locator('[data-direction]')
      .evaluateAll((cells) =>
        cells.map((cell) => ({
          text: cell.textContent ?? '',
          direction: cell.getAttribute('data-direction'),
          icon: cell.querySelector('svg') !== null,
          color: getComputedStyle(cell).color,
        })),
      );
  }

  test('up: sign, up icon and the gain color', async ({ page }) => {
    await showFixedQuotes(page);
    const [change, percent] = await cellsOf(page, 'AAPL');
    expect(change).toMatchObject({ text: '+1.24', direction: 'up', icon: true });
    expect(percent).toMatchObject({ text: '+0.54%', direction: 'up', icon: true });
    expect(change?.color).toBe(percent?.color);
  });

  test('down: U+2212 sign, down icon and the loss color, unlike the gain color', async ({
    page,
  }) => {
    await showFixedQuotes(page);
    const [change, percent] = await cellsOf(page, 'ABBV');
    expect(change).toMatchObject({ text: '−2.13', direction: 'down', icon: true });
    expect(percent).toMatchObject({ text: '−0.51%', direction: 'down', icon: true });
    const [up] = await cellsOf(page, 'AAPL');
    expect(change?.color).not.toBe(up?.color);
  });

  test('unchanged: no sign, no icon, the muted color', async ({ page }) => {
    await showFixedQuotes(page);
    const [change, percent] = await cellsOf(page, 'ABNB');
    expect(change).toMatchObject({ text: '0.00', direction: 'flat', icon: false });
    expect(percent).toMatchObject({ text: '0.00%', direction: 'flat', icon: false });
    const [up, down] = [(await cellsOf(page, 'AAPL'))[0], (await cellsOf(page, 'ABBV'))[0]];
    expect(change?.color).not.toBe(up?.color);
    expect(change?.color).not.toBe(down?.color);
  });

  test('rounds to zero: -0.01 shows down with the icon in the loss color, 0.00% shows flat, muted', async ({
    page,
  }) => {
    await showFixedQuotes(page);
    const [change, percent] = await cellsOf(page, 'ABT');
    expect(change).toMatchObject({ text: '−0.01', direction: 'down', icon: true });
    expect(percent).toMatchObject({ text: '0.00%', direction: 'flat', icon: false });
    const [down] = await cellsOf(page, 'ABBV');
    const [flat] = await cellsOf(page, 'ABNB');
    expect(change?.color).toBe(down?.color);
    expect(percent?.color).toBe(flat?.color);
    expect(percent?.color).not.toBe(change?.color);
  });
});

test.describe('Subscriptions follow the visible rows', () => {
  test('first view: one subscribe for the rows near the top, nothing else', async ({
    page,
    request,
  }) => {
    const order = bySymbol(await fetchStocks(request)).map((s) => s.symbol);
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await waitForPrices(page);
    await expect.poll(() => windowProblem(page, spy, order)).toBe('ok');
    expect(spy.framesOfType('subscribe')).toHaveLength(1);
    expect(spy.framesOfType('unsubscribe')).toHaveLength(0);
    expect(spy.subscribed()).toEqual(order.slice(0, spy.subscribed().length));
  });

  test('a small scroll inside the range sends nothing', async ({ page }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await waitForPrices(page);
    const before = spy.sent.length;
    await scrollListTo(page, 3 * 60);
    await expect.poll(() => listScrollTop(page)).toBeGreaterThanOrEqual(180);
    // Wait for live data to pass through at least two throttle windows, then look.
    const frames = spy.receivedFrames;
    await expect.poll(() => spy.receivedFrames - frames, { timeout: 5000 }).toBeGreaterThan(5);
    expect(spy.sent.length).toBe(before);
  });

  test('scrolling past the range: unsubscribe first, then subscribe, window matches', async ({
    page,
    request,
  }) => {
    const order = bySymbol(await fetchStocks(request)).map((s) => s.symbol);
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await waitForPrices(page);
    await expect.poll(() => windowProblem(page, spy, order)).toBe('ok');
    const before = spy.sent.length;

    await scrollListTo(page, 60 * 40);
    await expect.poll(() => windowProblem(page, spy, order), { timeout: 2000 }).toBe('ok');
    expect(spy.sent.slice(before).map((f) => f.message.type)).toEqual(['unsubscribe', 'subscribe']);
  });

  test('fast scrolling is throttled, and the final position is subscribed within 150 ms', async ({
    page,
    request,
  }) => {
    const big = await fetchStressList(request);
    const order = bySymbol(big).map((s) => s.symbol);
    const spy = await spyOnSocket(page);
    // The moments the page itself sends its subscription frames. The test process hears the
    // frames later and in bursts when the page is busy, which would shrink the gaps it measures.
    await page.addInitScript(() => {
      const sends: Array<{ at: number; type: string }> = [];
      (window as unknown as { __sends: typeof sends }).__sends = sends;
      const send = WebSocket.prototype.send;
      WebSocket.prototype.send = function (data) {
        try {
          const type = JSON.parse(String(data)).type;
          if (type === 'subscribe' || type === 'unsubscribe') {
            sends.push({ at: performance.now(), type });
          }
        } catch {}
        return send.call(this, data);
      };
    });
    await page.goto('/?stocks=5000');
    await expect(page.getByText(stocksText(big.length))).toBeVisible();
    await waitForRows(page);
    await expect.poll(() => windowProblem(page, spy, order)).toBe('ok');
    const before = await page.evaluate(
      () => (window as unknown as { __sends: unknown[] }).__sends.length,
    );

    // 20,000 px in one second, more than 300 rows.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const started = performance.now();
          const step = () => {
            const elapsed = performance.now() - started;
            document
              .querySelector('section[aria-label="Stock list"]')
              ?.scrollTo(0, Math.min(elapsed, 1000) * 20);
            if (elapsed < 1000) requestAnimationFrame(step);
            else resolve();
          };
          step();
        }),
    );
    const stoppedAt = Date.now();
    await expect
      .poll(() => windowProblem(page, spy, order, 'covers'), { timeout: 2000 })
      .toBe('ok');
    const settledIn = Date.now() - stoppedAt;
    // 150 ms from the spec, plus the time the test needs to notice (poll interval and transport).
    expect(settledIn).toBeLessThan(150 + 250);

    // Group the frames of one change (an unsubscribe and a subscribe sent together).
    const sends = await page.evaluate(
      () => (window as unknown as { __sends: Array<{ at: number }> }).__sends,
    );
    const changes: number[] = [];
    for (const frame of sends.slice(before)) {
      const last = changes.at(-1);
      if (last === undefined || frame.at - last > 25) changes.push(frame.at);
    }
    expect(changes.length).toBeGreaterThan(2);
    for (let i = 1; i < changes.length; i++) {
      expect((changes[i] as number) - (changes[i - 1] as number)).toBeGreaterThanOrEqual(150 - 25);
    }
  });

  test('searching narrows the subscriptions to the match', async ({ page }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await waitForPrices(page);
    await expect.poll(() => spy.subscribed().length).toBeGreaterThan(10);
    await search(page).fill('AAPL');
    await expect.poll(() => spy.subscribed(), { timeout: 2000 }).toEqual(['AAPL']);
  });
});

test.describe('Search', () => {
  test('by symbol, ignoring case', async ({ page, request }) => {
    const total = (await fetchStocks(request)).length;
    await page.goto('/');
    await waitForRows(page);
    await search(page).fill('aapl');
    await expect(page.getByText(`1 of ${count(total)} stocks`, { exact: true })).toBeVisible();
    expect(await symbolsOfRows(page)).toEqual(['AAPL']);
  });

  test('by company name, ignoring case and surrounding spaces', async ({ page, request }) => {
    const stocks = await fetchStocks(request);
    const expected = bySymbol(stocks).filter((s) =>
      `${s.symbol}\n${s.name}`.toLowerCase().includes('micro'),
    );
    expect(expected.map((s) => s.name).join(' ')).toMatch(/microsoft/i);
    expect(expected.length).toBeGreaterThan(1);
    await page.goto('/');
    await waitForRows(page);
    await search(page).fill(' micro ');
    await expect(
      page.getByText(`${expected.length} of ${count(stocks.length)} stocks`, { exact: true }),
    ).toBeVisible();
    expect(await symbolsOfRows(page)).toEqual(expected.map((s) => s.symbol));
  });

  test('no match shows the empty message; Clear search empties and focuses the box', async ({
    page,
    request,
  }) => {
    const total = (await fetchStocks(request)).length;
    await page.goto('/');
    await waitForRows(page);
    await search(page).fill('zzz');
    await expect(page.getByText('No stocks match “zzz”')).toBeVisible();
    await expect(page.getByText(`0 of ${count(total)} stocks`, { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Clear search' }).click();
    await expect(search(page)).toHaveValue('');
    await expect(search(page)).toBeFocused();
    await expect(page.getByText(stocksText(total))).toBeVisible();
    await waitForRows(page);
  });
});

test.describe('Sort', () => {
  test('by sector in both directions, with aria-sort on the pressed header only', async ({
    page,
    request,
  }) => {
    const stocks = await fetchStocks(request);
    await page.goto('/');
    await waitForRows(page);
    const sector = page.getByRole('columnheader', { name: 'Sector' });
    const symbol = page.getByRole('columnheader', { name: 'Symbol' });

    await sector.getByRole('button').click();
    await expect(sector).toHaveAttribute('aria-sort', 'ascending');
    await expect(symbol).not.toHaveAttribute('aria-sort', /.*/);
    await expect
      .poll(() => symbolsOfRows(page, 8))
      .toEqual(
        bySector(stocks)
          .slice(0, 8)
          .map((s) => s.symbol),
      );

    await sector.getByRole('button').click();
    await expect(sector).toHaveAttribute('aria-sort', 'descending');
    await expect
      .poll(() => symbolsOfRows(page, 8))
      .toEqual(
        bySector(stocks, 'desc')
          .slice(0, 8)
          .map((s) => s.symbol),
      );
  });

  // "Price columns" changed with price-sort: the headers are sort buttons now, see
  // e2e/price-sort.spec.ts ("Price columns: ...").

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 375, height: 812 } });
    test('the select sorts the cards from Z to A', async ({ page, request }) => {
      const stocks = await fetchStocks(request);
      // With the summary folded the first cards are on screen (more than five of them).
      await startWithSummaryHidden(page);
      await page.goto('/');
      await waitForRows(page);
      await page.getByRole('combobox', { name: 'Sort stocks' }).selectOption({
        label: 'Symbol, Z to A',
      });
      await expect
        .poll(() => symbolsOfRows(page, 6))
        .toEqual(
          bySymbol(stocks)
            .reverse()
            .slice(0, 6)
            .map((s) => s.symbol),
        );
    });
  });
});

test.describe('Updates per second control', () => {
  test('the default is selected, picking 60 sends one config, and it survives a reconnect', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await openSettings(page);
    await expect(tickButton(page, 10)).toHaveAttribute('aria-pressed', 'true');
    // The first config carries the page's stream settings (rows per tick and breadth) and the
    // default tick rate; nothing changes the tick rate until the user does.
    await expect.poll(() => spy.framesOfType('config').length).toBe(1);
    expect(spy.framesOfType('config')[0]?.message.tickRate).toBe(10);

    await tickButton(page, 60).click();
    await expect(tickButton(page, 60)).toHaveAttribute('aria-pressed', 'true');
    await expect(tickButton(page, 10)).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => spy.framesOfType('config').length).toBe(2);
    expect(spy.framesOfType('config')[1]?.message.tickRate).toBe(60);

    spy.drop();
    await expect.poll(() => spy.connections).toBe(2);
    await expect(chip(page)).toHaveText('Live');
    await expect.poll(() => spy.framesOfType('config', 2).length).toBe(1);
    expect(spy.framesOfType('config', 2)[0]?.message.tickRate).toBe(60);
    await openSettings(page);
    await expect(tickButton(page, 60)).toHaveAttribute('aria-pressed', 'true');
  });

  test('keyboard: arrow moves focus, Enter selects', async ({ page }) => {
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await openSettings(page);
    await tickButton(page, 10).focus();
    await page.keyboard.press('ArrowRight');
    await expect(tickButton(page, 30)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(tickButton(page, 30)).toHaveAttribute('aria-pressed', 'true');
    await expect(tickButton(page, 10)).toHaveAttribute('aria-pressed', 'false');
  });
});

test.describe('Updates per second control, keyboard', () => {
  test('Space selects the focused option after the right arrow', async ({ page }) => {
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await openSettings(page);
    await expect(tickButton(page, 10)).toHaveAttribute('aria-pressed', 'true');
    await tickButton(page, 10).focus();
    await page.keyboard.press('ArrowRight');
    await expect(tickButton(page, 30)).toBeFocused();
    await page.keyboard.press('Space');
    await expect(tickButton(page, 30)).toHaveAttribute('aria-pressed', 'true');
    await expect(tickButton(page, 10)).toHaveAttribute('aria-pressed', 'false');
  });
});

test.describe('Connection state is always visible', () => {
  const simulated = (page: Page) => page.getByText(/simulated prices/i);

  test('Live: the chip says Live and no "Simulated prices" element exists', async ({ page }) => {
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await waitForRows(page);
    await expect(page.getByRole('button', { name: /Simulated prices/i })).toHaveCount(0);
    await expect(simulated(page)).toHaveCount(0);
  });

  test('Simulated prices described: no such element on Markets or a stock page, in any state', async ({
    page,
    context,
  }) => {
    const spy = await spyOnSocket(page);
    const none = async () => {
      await expect(simulated(page)).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Simulated prices/i })).toHaveCount(0);
      await expect(page.getByLabel(/Simulated prices/i)).toHaveCount(0);
    };
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await none();

    spy.holdNewConnections();
    spy.drop();
    await expect(chip(page)).toHaveText('Reconnecting');
    await none();
    spy.release();
    await expect(chip(page)).toHaveText('Live', { timeout: 20_000 });

    await context.setOffline(true);
    await expect(chip(page)).toHaveText('Offline');
    await none();
    await context.setOffline(false);
    await expect(chip(page)).toHaveText('Live', { timeout: 20_000 });

    await page.goto('/stocks/AAPL');
    await expect(chip(page)).toHaveText('Live');
    await none();
  });
});

test.describe('Disconnected banners keep the last prices', () => {
  /** Every visible row shows the last price the page received for its symbol. */
  async function expectLastPrices(page: Page, spy: SocketSpy) {
    await expect
      .poll(async () => {
        const visible = await visibleRows(page);
        const shown = await page.evaluate(
          (symbols) =>
            symbols.map(
              (symbol) =>
                [...document.querySelectorAll('tbody tr[aria-rowindex]')]
                  .find((row) => row.querySelector('span.truncate')?.textContent === symbol)
                  ?.querySelectorAll('td')[2]?.textContent ?? 'missing',
            ),
          visible.map((v) => v.symbol),
        );
        const wanted = visible.map((v) => {
          const quote = spy.lastQuote.get(v.symbol);
          return quote ? money(quote.price) : 'no quote';
        });
        return JSON.stringify(shown) === JSON.stringify(wanted) ? 'ok' : { shown, wanted };
      })
      .toBe('ok');
  }

  test('reconnecting: the banner, the last prices, then live again', async ({ page }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await waitForPrices(page);
    await expect(chip(page)).toHaveText('Live');

    spy.holdNewConnections();
    spy.drop();
    await expect(chip(page)).toHaveText('Reconnecting');
    await expect(page.getByText('Reconnecting to live prices.')).toBeVisible();
    await expectLastPrices(page, spy);

    spy.release();
    await expect(chip(page)).toHaveText('Live', { timeout: 20_000 });
    await expect(page.getByText('Reconnecting to live prices.')).toHaveCount(0);
  });

  test('offline: the banner and the last prices', async ({ page, context }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await waitForPrices(page);
    await expect(chip(page)).toHaveText('Live');

    await context.setOffline(true);
    await expect(chip(page)).toHaveText('Offline');
    await expect(page.getByText("You're offline.")).toBeVisible();
    await expectLastPrices(page, spy);

    await context.setOffline(false);
    await expect(chip(page)).toHaveText('Live', { timeout: 20_000 });
    await expect(page.getByText("You're offline.")).toHaveCount(0);
  });

  test('page out of date: the banner with Reload, which reloads the page', async ({ page }) => {
    await spyOnSocket(page, 'refuse-version');
    await page.goto('/');
    await expect(page.getByText('This page is out of date.')).toBeVisible();
    await expect(chip(page)).toHaveText('Offline');
    await Promise.all([
      page.waitForEvent('load'),
      page.getByRole('button', { name: 'Reload' }).click(),
    ]);
    await expect(page.getByText('This page is out of date.')).toBeVisible();
  });
});

test.describe('Desktop table and phone cards', () => {
  test('desktop: headers, 60 px rows, sticky header', async ({ page }) => {
    await page.goto('/');
    await waitForRows(page);
    const table = page.getByRole('table', { name: 'Stocks' });
    for (const name of [
      'Symbol',
      'Sector',
      'Price',
      'Change',
      'Change %',
      'Day range',
      '1D',
      'Volume',
      'Market cap',
    ]) {
      await expect(table.getByRole('columnheader', { name, exact: true })).toBeVisible();
    }
    // The last column's header is named "Watchlist" for assistive technology and is not visible.
    const watchHeader = table.getByRole('columnheader', { name: 'Watchlist', exact: true });
    await expect(watchHeader).toHaveCount(1);
    // The cell is as wide as its column, but its text is visually hidden: a 1 x 1 px box.
    const hiddenText = await watchHeader.evaluate((th) => {
      const boxes = [...th.querySelectorAll('*')]
        .filter((el) => el.textContent?.trim() === 'Watchlist')
        .map((el) => el.getBoundingClientRect());
      return boxes.length > 0 && boxes.every((box) => box.width <= 1 && box.height <= 1);
    });
    expect(hiddenText, 'the Watchlist header text is visually hidden').toBe(true);
    const withoutStar = await page.evaluate(
      () =>
        [...document.querySelectorAll('tbody tr[aria-rowindex]')].filter(
          (row) => !row.querySelector('button[aria-pressed][aria-label^="Watch "]'),
        ).length,
    );
    expect(withoutStar, 'rows without a star button').toBe(0);
    const heights = await page.evaluate(() =>
      [...document.querySelectorAll('tbody tr[aria-rowindex]')].map(
        (row) => row.getBoundingClientRect().height,
      ),
    );
    expect(heights.length).toBeGreaterThan(5);
    expect(heights.every((h) => h === 60)).toBe(true);

    await scrollListTo(page, 2000);
    const header = table.getByRole('columnheader', { name: 'Symbol' });
    await expect(header).toBeInViewport({ ratio: 1 });
    // Pinned at the top of the table box.
    const boxTop = (await tableBox(page).boundingBox())?.y ?? 0;
    await expect
      .poll(async () => Math.abs(((await header.boundingBox())?.y ?? -99) - boxTop))
      .toBeLessThanOrEqual(2);
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test('cards are 68 px high and the page does not scroll sideways', async ({ page }) => {
      await startWithSummaryHidden(page);
      await page.goto('/');
      await waitForRows(page);
      await expect(page.getByRole('table')).toHaveCount(0);
      const heights = await page.evaluate(() =>
        [...document.querySelectorAll('ul[aria-label="Stocks"] > li')].map(
          (row) => row.getBoundingClientRect().height,
        ),
      );
      expect(heights.length).toBeGreaterThan(5);
      expect(heights.every((h) => h === 68)).toBe(true);
      const withoutStar = await page.evaluate(
        () =>
          [...document.querySelectorAll('ul[aria-label="Stocks"] > li')].filter(
            (row) => !row.querySelector('button[aria-pressed][aria-label^="Watch "]'),
          ).length,
      );
      expect(withoutStar, 'cards without a star button').toBe(0);
      const widths = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      }));
      expect(widths.page).toBeLessThanOrEqual(widths.viewport);
    });

    test('Touch targets on a phone: every control takes taps over at least 40 px', async ({
      page,
    }) => {
      await page.goto('/');
      await waitForRows(page);
      await expect(chip(page)).toHaveText('Live');
      const controls: Record<string, Locator> = {
        'search box': search(page),
        'sort select': page.getByRole('combobox', { name: 'Sort stocks' }),
        'Sector dropdown': page.getByRole('combobox', { name: 'Sector', exact: true }),
        'Stream settings': settingsButton(page),
        'Pause button': page.getByRole('button', { name: 'Pause', exact: true }),
        'Hide summary': page.getByRole('button', { name: 'Hide summary', exact: true }),
        'All option': page.getByRole('tab', { name: 'All', exact: true }),
        'Watchlist option': page.getByRole('tab', { name: /^Watchlist/ }),
        'first card star': page.getByRole('button', { name: /^Watch / }).first(),
      };
      // One tile per sector of the summary (they arrive within a second).
      const tiles = page.getByRole('group', { name: 'Sectors today' }).getByRole('button');
      await expect.poll(() => tiles.count()).toBeGreaterThan(3);
      for (let i = 0; i < (await tiles.count()); i++) controls[`sector tile ${i}`] = tiles.nth(i);

      for (const [name, locator] of Object.entries(controls)) {
        await expect(locator, `${name} exists`).toHaveCount(1);
        await locator.scrollIntoViewIfNeeded();
        // The tap area is what answers a tap: probe points above and below the center and
        // count how far up and down the control (or a part of it) is the element hit.
        const reach = await locator.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          const x = rect.left + rect.width / 2;
          const hits = (y: number) => {
            const hit = document.elementFromPoint(x, y);
            return hit !== null && el.contains(hit);
          };
          const centerY = rect.top + rect.height / 2;
          let up = 0;
          let down = 0;
          while (up < 60 && hits(centerY - up - 1)) up++;
          while (down < 60 && hits(centerY + down + 1)) down++;
          return up + down + 1;
        });
        expect.soft(reach, `${name} tap area height`).toBeGreaterThanOrEqual(40);
      }
    });

    test('a long company name ends with an ellipsis and the card stays 68 px', async ({ page }) => {
      await startWithSummaryHidden(page);
      await page.goto('/');
      await waitForRows(page);
      await search(page).fill('BRK.B');
      const card = page.locator('ul[aria-label="Stocks"] > li').filter({ hasText: 'BRK.B' });
      await expect(card).toHaveCount(1);
      // The price column's width sets the room left for the name, so measure once a price shows.
      await expect(card.getByText(PRICE)).toBeVisible();
      const info = await card.evaluate((li) => {
        const name = li.querySelectorAll('span.truncate')[1] as HTMLElement;
        const style = getComputedStyle(name);
        return {
          text: name.textContent,
          clipped: name.scrollWidth > name.clientWidth,
          ellipsis: style.textOverflow === 'ellipsis' && style.whiteSpace === 'nowrap',
          height: li.getBoundingClientRect().height,
        };
      });
      expect(info.text).toContain('Berkshire Hathaway');
      expect(info.clipped).toBe(true);
      expect(info.ellipsis).toBe(true);
      expect(info.height).toBe(68);
    });
  });
});

test.describe('Only the visible rows exist in the page', () => {
  test('5,000 stocks: fewer than 100 rows, aria-rowcount, row positions, the last row', async ({
    page,
    request,
  }) => {
    const big = await fetchStressList(request);
    const order = bySymbol(big).map((s) => s.symbol);
    await page.goto('/?stocks=5000');
    await expect(page.getByText(stocksText(5000))).toBeVisible();
    await waitForRows(page);

    expect(await rows(page).count()).toBeLessThan(100);
    await expect(page.getByRole('table', { name: 'Stocks' })).toHaveAttribute(
      'aria-rowcount',
      '5001',
    );
    const rendered = await page.evaluate(() =>
      [...document.querySelectorAll('tbody tr[aria-rowindex]')].map((row) => ({
        rowindex: Number(row.getAttribute('aria-rowindex')),
        symbol: row.querySelector('span.truncate')?.textContent ?? '',
      })),
    );
    expect(rendered.length).toBeGreaterThan(5);
    for (const { rowindex, symbol } of rendered) expect(symbol).toBe(order[rowindex - 2]);

    await tableBox(page).evaluate((box) => box.scrollTo(0, box.scrollHeight));
    await expect
      .poll(async () => (await visibleRows(page)).at(-1)?.symbol, { timeout: 5000 })
      .toBe(order.at(-1));
    const tail = await page
      .locator('tbody tr[aria-rowindex]')
      .evaluateAll((els) => Number(els.at(-1)?.getAttribute('aria-rowindex')));
    expect(tail).toBe(5001);
  });
});

test.describe('Keyboard and screen reader access', () => {
  test('no element showing a price is in a live region', async ({ page }) => {
    await page.goto('/');
    await waitForPrices(page);
    const result = await page.evaluate(() => {
      const priced = [...document.querySelectorAll('td, li span')].filter((el) =>
        /^\$[\d,]+\.\d{2}$/.test(el.textContent?.trim() ?? ''),
      );
      return {
        priced: priced.length,
        live: priced.filter((el) =>
          el.closest(
            '[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"], [role="log"]',
          ),
        ).length,
      };
    });
    expect(result.priced).toBeGreaterThan(5);
    expect(result.live).toBe(0);
  });
});

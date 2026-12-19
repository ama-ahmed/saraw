import { expect, type Page, type Request, test } from '@playwright/test';
import {
  API,
  bySymbol,
  chooseStocks,
  closeSettings,
  connectionChip,
  expectStocks,
  fetchStocks,
  listScrollTop,
  openSettings,
  readout,
  readoutNumber,
  rowsOption,
  type SocketSpy,
  type Stock,
  scrollListTo,
  settingsButton,
  settingsPanel,
  spyOnSocket,
  stocksSelect,
  tableBox,
} from './support.ts';

// Browser scenarios of openspec/changes/live-controls/specs: market-controls, navigation,
// watchlist ("Outside the chosen stock count") and stock-list ("Only the visible rows exist in
// the page", "Visible rows only"). They run against the real server on 8180 (universe of
// 20,000, default list of 151) and the dev server on 5180. `routeWebSocket` records the page's
// frames and what reaches it. Live data is waited for with polls, never with fixed sleeps; the
// only waits are the windows in which something must NOT happen (`expectQuiet`).

const PRICE = /^\$[\d,]+\.\d{2}$/;
const WATCHLIST_KEY = 'mini-trading-app:watchlist:v1';

const chip = connectionChip;
const count = (n: number) => n.toLocaleString('en-US');
const stocksText = (n: number) => new RegExp(`^${count(n)} stocks?$`);
const pauseButton = (page: Page) => page.getByRole('button', { name: 'Pause', exact: true });
const resumeButton = (page: Page) => page.getByRole('button', { name: 'Resume', exact: true });
const rows = (page: Page) => page.locator('tbody tr[aria-rowindex], ul[aria-label="Stocks"] > li');
const loadError = (page: Page) => page.getByText("Couldn't load the stock list");
const summaryStrip = (page: Page) => page.getByRole('region', { name: 'Market summary' });
const gauge = (page: Page) => page.getByRole('region', { name: 'Breadth' });
const rowLink = (page: Page, symbol: string) =>
  page.getByRole('link', { name: new RegExp(`^${symbol.replace('.', '\\.')}\\b`) });
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const livePrice = (page: Page) => page.getByTestId('live-price');
const watchTab = (page: Page) => page.getByRole('tab', { name: /^Watchlist/ });

/** The path and query the address bar shows. */
const where = (page: Page) => {
  const url = new URL(page.url());
  return `${url.pathname}${url.search}`;
};

async function waitForRows(page: Page) {
  await expect(rows(page).first()).toBeVisible();
}

/** The price texts of the rows on screen, by symbol. */
async function visiblePrices(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() => {
    const found: Record<string, string> = {};
    // The rows in view: inside the table box under its header, or in the window on a phone.
    const box = document.querySelector('section[aria-label="Stock list"]');
    const bounds = box ? box.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
    const top = bounds.top + (document.querySelector('thead')?.getBoundingClientRect().height ?? 0);
    for (const row of document.querySelectorAll('tbody tr[aria-rowindex]')) {
      const rect = row.getBoundingClientRect();
      if (rect.bottom <= top || rect.top >= bounds.bottom) continue;
      const symbol = row.querySelector('span.truncate')?.textContent ?? '';
      found[symbol] = row.querySelectorAll('td')[2]?.textContent ?? '';
    }
    return found;
  });
}

/** Checks `violations()` stays 0 for `ms`, looking every 100 ms. For things that must not happen. */
async function expectQuiet(violations: () => number | Promise<number>, ms: number, what: string) {
  const end = Date.now() + ms;
  do {
    expect(await violations(), what).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 100));
  } while (Date.now() < end);
}

/** The config frame that pauses (or resumes) the stream, and a moment after the server has it. */
async function configSent(
  spy: SocketSpy,
  predicate: (m: SocketSpy['sent'][number]['message']) => boolean,
) {
  await expect
    .poll(() => spy.framesOfType('config').some((f) => predicate(f.message)), { timeout: 5000 })
    .toBe(true);
  const frame = spy
    .framesOfType('config')
    .filter((f) => predicate(f.message))
    .at(-1);
  return (frame?.at ?? Date.now()) + 400;
}

/** The share and the three counts of the breadth gauge, or null while they show `—`. */
async function gaugeValues(
  page: Page,
): Promise<{ share: number; up: number; down: number; flat: number } | null> {
  const text = (await gauge(page).innerText()).replace(/,/g, '');
  const share = /(\d+)%\s+up/.exec(text);
  const up = /▲\s*(\d+)/.exec(text);
  const down = /▼\s*(\d+)/.exec(text);
  const flat = /(\d+)\s+flat/.exec(text);
  if (!share || !up || !down || !flat) return null;
  return {
    share: Number(share[1]),
    up: Number(up[1]),
    down: Number(down[1]),
    flat: Number(flat[1]),
  };
}

async function seedWatchlist(page: Page, symbols: string[]) {
  await page.addInitScript(
    ([key, value]) => {
      if (sessionStorage.getItem('test-seeded')) return;
      sessionStorage.setItem('test-seeded', '1');
      localStorage.setItem(key as string, value as string);
    },
    [WATCHLIST_KEY, JSON.stringify({ symbols })],
  );
}

async function universe(
  request: Parameters<typeof fetchStocks>[0],
  size: number,
): Promise<Stock[]> {
  const response = await request.get(`${API}/api/stocks?count=${size}`);
  return ((await response.json()) as { stocks: Stock[] }).stocks;
}

/** The last generated stock (not one of the 151 real ones) in symbol order, in a list of 20,000. */
async function lastGenerated(request: Parameters<typeof fetchStocks>[0]): Promise<Stock> {
  const real = new Set((await fetchStocks(request)).map((s) => s.symbol));
  const generated = bySymbol(await universe(request, 20000)).filter((s) => !real.has(s.symbol));
  return generated.at(-1) as Stock;
}

// ---------------------------------------------------------------------------------------------
// Stocks setting in the toolbar

test.describe('Stocks setting in the toolbar', () => {
  test('Default: 151, "151 stocks", requested with count=151', async ({ page }) => {
    const requests: Request[] = [];
    page.on('request', (request) => {
      if (/\/api\/stocks(\?|$)/.test(request.url())) requests.push(request);
    });
    await page.goto('/');
    await waitForRows(page);
    await expectStocks(page, '151');
    await expect(page.getByText(stocksText(151))).toBeVisible();
    expect(requests.map((r) => new URL(r.url()).search)).toContain('?count=151');
  });

  test('Pick 20,000: the address replaces the entry, the list loads, the search and sort stay', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForRows(page);
    const entries = await page.evaluate(() => history.length);

    // Sort by Sector and search, then change the size.
    await page
      .getByRole('columnheader', { name: /Sector/ })
      .getByRole('button')
      .click();
    const sectorSort = await page
      .getByRole('columnheader', { name: /Sector/ })
      .getAttribute('aria-sort');
    expect(sectorSort).toMatch(/ascending|descending/);
    await page.getByRole('textbox', { name: 'Search stocks' }).fill('AA');
    await expect(page.getByText(/^\d+ of 151 stocks$/)).toBeVisible();

    await chooseStocks(page, '20000');
    await expect.poll(() => where(page)).toBe('/?stocks=20000');
    expect(await page.evaluate(() => history.length)).toBe(entries);
    await expect(page.getByText(/^\d+ of 20,000 stocks$/)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('textbox', { name: 'Search stocks' })).toHaveValue('AA');
    await expect(page.getByRole('columnheader', { name: /Sector/ })).toHaveAttribute(
      'aria-sort',
      sectorSort ?? '',
    );

    // Clear the search: the header reads "20,000 stocks".
    await page.getByRole('textbox', { name: 'Search stocks' }).fill('');
    await expect(page.getByText(stocksText(20000))).toBeVisible();
  });

  test('Pick 20,000: a search for ZAAAA shows one row, a generated stock', async ({
    page,
    request,
  }) => {
    const real = new Set((await fetchStocks(request)).map((s) => s.symbol));
    await page.goto('/');
    await waitForRows(page);
    await page
      .getByRole('columnheader', { name: /Sector/ })
      .getByRole('button')
      .click();
    const sectorSort = await page
      .getByRole('columnheader', { name: /Sector/ })
      .getAttribute('aria-sort');
    expect(sectorSort).toMatch(/ascending|descending/);

    await chooseStocks(page, '20000');
    // THEN the address becomes /?stocks=20000
    await expect.poll(() => where(page)).toBe('/?stocks=20000');
    // AND the header shows "20,000 stocks" once the list has loaded
    await expect(page.getByText(stocksText(20000))).toBeVisible({ timeout: 15_000 });

    // AND a search for ZAAAA shows one row, a generated stock
    const search = page.getByRole('textbox', { name: 'Search stocks' });
    await search.fill('ZAAAA');
    await expect(rowLink(page, 'ZAAAA')).toBeVisible();
    await expect(rows(page)).toHaveCount(1);
    expect(real.has('ZAAAA'), 'ZAAAA is not one of the 151 real stocks').toBe(false);

    // AND the search and the sort stay as they were
    await expect(search).toHaveValue('ZAAAA');
    await expect(page.getByRole('columnheader', { name: /Sector/ })).toHaveAttribute(
      'aria-sort',
      sectorSort ?? '',
    );
  });

  test('Back to the default: the address drops stocks and keeps the view', async ({ page }) => {
    await page.goto('/?view=watchlist&stocks=5000');
    await expectStocks(page, '5000');
    await chooseStocks(page, '151');
    await expect.poll(() => where(page)).toBe('/?view=watchlist');
    await expectStocks(page, '151');
  });

  test('Server cannot be reached for the new size: the error, "Try again", the choice shown', async ({
    page,
  }) => {
    await page.route(/\/api\/stocks\?count=1000$/, (route) =>
      route.fulfill({ status: 500, body: '{}' }),
    );
    await page.goto('/');
    await waitForRows(page);
    await chooseStocks(page, '1000');
    await expect(loadError(page)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expectStocks(page, '1000');
  });
});

test.describe('Stock lists of other sizes', () => {
  test('Fewer stocks than asked: 5,000 stocks answered for 20,000 show "5,000 stocks"', async ({
    page,
    request,
  }) => {
    const five = await universe(request, 5000);
    await page.route(/\/api\/stocks\?count=20000$/, (route) =>
      route.fulfill({ json: { stocks: five } }),
    );
    await page.goto('/');
    await waitForRows(page);
    await chooseStocks(page, '20000');
    await expect(page.getByText(stocksText(5000))).toBeVisible({ timeout: 15_000 });
    await expectStocks(page, '20000');
  });

  test('Large lists are not stored, and come back from memory while fetched again', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForRows(page);
    await chooseStocks(page, '20000');
    await expect(page.getByText(stocksText(20000))).toBeVisible({ timeout: 15_000 });

    // No stored value holds more than 151 stocks (an array of objects with a `symbol`).
    const largest = await page.evaluate(() => {
      let most = 0;
      const walk = (value: unknown) => {
        if (Array.isArray(value)) {
          if (value.some((v) => v && typeof v === 'object' && 'symbol' in v)) {
            most = Math.max(most, value.length);
          }
          for (const item of value) walk(item);
        } else if (value && typeof value === 'object') {
          for (const item of Object.values(value)) walk(item);
        }
      };
      for (let i = 0; i < localStorage.length; i++) {
        const raw = localStorage.getItem(localStorage.key(i) ?? '');
        try {
          walk(JSON.parse(raw ?? 'null'));
        } catch {
          // not JSON
        }
      }
      return most;
    });
    expect(largest).toBeLessThanOrEqual(151);

    await chooseStocks(page, '151');
    await expect(page.getByText(stocksText(151))).toBeVisible();
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    let asked = false;
    await page.route(/\/api\/stocks\?count=20000$/, async (route) => {
      asked = true;
      await gate;
      await route.continue();
    });
    await chooseStocks(page, '20000');
    // From memory while the request is held.
    await expect(page.getByText(stocksText(20000))).toBeVisible();
    await expect.poll(() => asked).toBe(true);
    await waitForRows(page);
    open();
    await expect(page.getByText(stocksText(20000))).toBeVisible();
  });
});

// ---------------------------------------------------------------------------------------------
// Stocks setting in the address

test.describe('Stocks setting in the address', () => {
  test('Shared link: /?stocks=5000 shows 5,000', async ({ page }) => {
    await page.goto('/?stocks=5000');
    await expectStocks(page, '5000');
    await openSettings(page);
    await expect(stocksSelect(page).locator('option:checked')).toHaveText('5,000');
    await closeSettings(page);
    await expect(page.getByText(stocksText(5000))).toBeVisible();
  });

  for (const [address, expected] of [
    ['/?stocks=7&view=watchlist', '/?view=watchlist'],
    ['/?stocks=abc', '/'],
    ['/?stocks=1000&stocks=5000', '/'],
  ] as const) {
    test(`Unusable value: ${address} becomes ${expected} with 151 stocks`, async ({ page }) => {
      await page.goto(address);
      await expect.poll(() => where(page)).toBe(expected);
      await expectStocks(page, '151');
      if (!address.includes('watchlist'))
        await expect(page.getByText(stocksText(151))).toBeVisible();
      else await expect(page.getByText(/in your watchlist$/)).toBeVisible();
    });
  }
});

// ---------------------------------------------------------------------------------------------
// Pause and resume

test.describe('Pause and resume', () => {
  test('Pause: config paused true, "Resume", no price change, no quotes or breadth for 2 s, still Live', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await waitForRows(page);
    await expect(page.getByRole('cell', { name: PRICE }).first()).toBeVisible();
    await expect
      .poll(() => spy.receivedOfType('quotes', Date.now() - 500).length, { timeout: 5000 })
      .toBeGreaterThan(0);

    await pauseButton(page).click();
    await expect(resumeButton(page)).toBeVisible();
    const handled = await configSent(spy, (m) => m.paused === true);
    await expect.poll(() => Date.now() >= handled, { intervals: [50] }).toBe(true);

    const before = await visiblePrices(page);
    expect(Object.keys(before).length).toBeGreaterThan(5);
    await expectQuiet(
      () =>
        spy.receivedOfType('quotes', handled).length +
        spy.receivedOfType('breadth', handled).length,
      2000,
      'quotes or breadth messages while paused',
    );
    expect(await visiblePrices(page)).toEqual(before);
    await expect(chip(page)).toHaveText('Live');
  });

  test('Resume: config paused false, "Pause", and a visible price changes within 2 s', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await expect(page.getByRole('cell', { name: PRICE }).first()).toBeVisible();
    await pauseButton(page).click();
    const handled = await configSent(spy, (m) => m.paused === true);
    await expect.poll(() => Date.now() >= handled, { intervals: [50] }).toBe(true);
    const paused = await visiblePrices(page);

    await resumeButton(page).click();
    await expect(pauseButton(page)).toBeVisible();
    await expect
      .poll(() => spy.framesOfType('config').at(-1)?.message.paused, { timeout: 2000 })
      .toBe(false);
    await expect
      .poll(async () => JSON.stringify(await visiblePrices(page)) !== JSON.stringify(paused), {
        timeout: 2000,
      })
      .toBe(true);
  });

  test('Scrolling while paused: rows never shown before show the price of their snapshot', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await expect(page.getByRole('cell', { name: PRICE }).first()).toBeVisible();
    const shownBefore = new Set(Object.keys(await visiblePrices(page)));
    await pauseButton(page).click();
    const handled = await configSent(spy, (m) => m.paused === true);
    await expect.poll(() => Date.now() >= handled, { intervals: [50] }).toBe(true);

    await scrollListTo(page, 5000);
    await expect
      .poll(async () => {
        const prices = await visiblePrices(page);
        const symbols = Object.keys(prices);
        return (
          symbols.length > 5 &&
          symbols.every((s) => !shownBefore.has(s)) &&
          Object.values(prices).every((p) => PRICE.test(p))
        );
      })
      .toBe(true);
    // Every shown price is the one of the snapshot the server sent for that row.
    const prices = await visiblePrices(page);
    for (const [symbol, text] of Object.entries(prices)) {
      const quote = spy.lastQuote.get(symbol);
      expect(quote, `a snapshot for ${symbol}`).toBeDefined();
      expect(text).toBe(
        new Intl.NumberFormat('en-US', {
          style: 'currency',
          currency: 'USD',
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(quote?.price ?? 0),
      );
    }
    expect(spy.receivedOfType('snapshot', handled).length).toBeGreaterThan(0);
    await expect(resumeButton(page)).toBeVisible();
  });

  test('Leaving Markets resumes, and Markets reads "Pause" again', async ({ page }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await expect(page.getByRole('cell', { name: PRICE }).first()).toBeVisible();
    await pauseButton(page).click();
    await expect(resumeButton(page)).toBeVisible();

    const frames = spy.framesOfType('config').length;
    await rowLink(page, 'AAPL').click();
    await expect(page).toHaveURL(/\/stocks\/AAPL$/);
    await expect
      .poll(() => spy.framesOfType('config').slice(frames).at(-1)?.message.paused)
      .toBe(false);
    await expect(livePrice(page)).toHaveText(PRICE);
    const first = await livePrice(page).innerText();
    await expect.poll(() => livePrice(page).innerText(), { timeout: 5000 }).not.toBe(first);

    await page.getByRole('link', { name: 'Markets', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(pauseButton(page)).toBeVisible();
  });

  test('Pause survives a reconnect: the first config of the new connection has paused true', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await pauseButton(page).click();
    await expect(resumeButton(page)).toBeVisible();
    await expect
      .poll(() => spy.framesOfType('config', 1).some((f) => f.message.paused === true))
      .toBe(true);

    spy.drop();
    await expect.poll(() => spy.connections).toBe(2);
    await expect(chip(page)).toHaveText('Live');
    await expect.poll(() => spy.framesOfType('config', 2).length).toBeGreaterThan(0);
    expect(spy.framesOfType('config', 2)[0]?.message.paused).toBe(true);
    await expect(resumeButton(page)).toBeVisible();
  });
});

// ---------------------------------------------------------------------------------------------
// Hidden tab pauses the stream (live-quotes). Headless Chromium never hides a page for real, so
// the page's visibility is switched by script: `document.visibilityState` and the event.

async function setPageHidden(page: Page, hidden: boolean) {
  await page.evaluate((value) => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => (value ? 'hidden' : 'visible'),
    });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

async function liveMarkets(page: Page) {
  const spy = await spyOnSocket(page);
  await page.goto('/');
  await expect(chip(page)).toHaveText('Live');
  await expect(page.getByRole('cell', { name: PRICE }).first()).toBeVisible();
  await expect
    .poll(() => spy.receivedOfType('quotes', Date.now() - 500).length, { timeout: 5000 })
    .toBeGreaterThan(0);
  return spy;
}

test.describe('Hidden tab pauses the stream', () => {
  test('Hiding the tab: config paused true, no quotes for 2 s, the button still reads "Pause"', async ({
    page,
  }) => {
    const spy = await liveMarkets(page);
    await setPageHidden(page, true);
    const handled = await configSent(spy, (m) => m.paused === true);
    await expect.poll(() => Date.now() >= handled, { intervals: [50] }).toBe(true);
    await expectQuiet(
      () => spy.receivedOfType('quotes', handled).length,
      2000,
      'quotes messages while the page is hidden',
    );
    await expect(pauseButton(page)).toBeVisible();
  });

  test('Showing the tab: config paused false and a visible price changes within 2 s', async ({
    page,
  }) => {
    const spy = await liveMarkets(page);
    await setPageHidden(page, true);
    const handled = await configSent(spy, (m) => m.paused === true);
    await expect.poll(() => Date.now() >= handled, { intervals: [50] }).toBe(true);
    const hidden = await visiblePrices(page);

    await setPageHidden(page, false);
    await expect
      .poll(() => spy.framesOfType('config').at(-1)?.message.paused, { timeout: 2000 })
      .toBe(false);
    await expect
      .poll(async () => JSON.stringify(await visiblePrices(page)) !== JSON.stringify(hidden), {
        timeout: 2000,
      })
      .toBe(true);
    await expect(pauseButton(page)).toBeVisible();
  });

  test('The user\'s pause outlasts a hidden tab: no paused false, the button reads "Resume"', async ({
    page,
  }) => {
    const spy = await liveMarkets(page);
    await pauseButton(page).click();
    await configSent(spy, (m) => m.paused === true);
    const frames = spy.framesOfType('config').length;

    await setPageHidden(page, true);
    await setPageHidden(page, false);
    await expectQuiet(
      () =>
        spy
          .framesOfType('config')
          .slice(frames)
          .filter((f) => f.message.paused === false).length,
      1000,
      'a config resuming the stream',
    );
    await expect(resumeButton(page)).toBeVisible();
  });

  test('Reconnect while hidden: the first config of the new connection has paused true', async ({
    page,
  }) => {
    const spy = await liveMarkets(page);
    await setPageHidden(page, true);
    await configSent(spy, (m) => m.paused === true);

    spy.drop();
    await expect.poll(() => spy.connections).toBe(2);
    await expect.poll(() => spy.framesOfType('config', 2).length).toBeGreaterThan(0);
    expect(spy.framesOfType('config', 2)[0]?.message.paused).toBe(true);
    await setPageHidden(page, false);
    await expect
      .poll(() => spy.framesOfType('config', 2).at(-1)?.message.paused, { timeout: 2000 })
      .toBe(false);
  });

  test('Stock page in a hidden tab: paused while hidden, the live price moves once shown', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/stocks/AAPL');
    await expect(livePrice(page)).toHaveText(PRICE);
    await setPageHidden(page, true);
    await configSent(spy, (m) => m.paused === true);

    await setPageHidden(page, false);
    await expect
      .poll(() => spy.framesOfType('config').at(-1)?.message.paused, { timeout: 2000 })
      .toBe(false);
    const shown = await livePrice(page).innerText();
    await expect.poll(() => livePrice(page).innerText(), { timeout: 5000 }).not.toBe(shown);
  });
});

// ---------------------------------------------------------------------------------------------
// Rows per tick

test.describe('Rows per tick', () => {
  test('Default: the first config has rowsPerTick 20 and 20% is selected', async ({ page }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await expect.poll(() => spy.framesOfType('config').length).toBeGreaterThan(0);
    expect(spy.framesOfType('config')[0]?.message.rowsPerTick).toBe(20);
    await openSettings(page);
    await expect(rowsOption(page, 20)).toHaveAttribute('aria-pressed', 'true');
    await expect(rowsOption(page, 5)).toHaveAttribute('aria-pressed', 'false');
    await expect(rowsOption(page, 50)).toHaveAttribute('aria-pressed', 'false');
  });

  test('Pick 50%: one config with rowsPerTick 50 and 50% selected', async ({ page }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await expect.poll(() => spy.framesOfType('config').length).toBeGreaterThan(0);
    const before = spy.framesOfType('config').length;

    await openSettings(page);
    await rowsOption(page, 50).click();
    await expect(rowsOption(page, 50)).toHaveAttribute('aria-pressed', 'true');
    await expect(rowsOption(page, 20)).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => spy.framesOfType('config').length).toBe(before + 1);
    await expectQuiet(() => spy.framesOfType('config').length - (before + 1), 500, 'extra configs');
    expect(spy.framesOfType('config').at(-1)?.message.rowsPerTick).toBe(50);
  });

  test('Keyboard: right arrow moves focus to 50%, Enter selects it', async ({ page }) => {
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await openSettings(page);
    await expect(rowsOption(page, 20)).toHaveAttribute('aria-pressed', 'true');
    await rowsOption(page, 20).focus();
    await page.keyboard.press('ArrowRight');
    await expect(rowsOption(page, 50)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(rowsOption(page, 50)).toHaveAttribute('aria-pressed', 'true');
    await expect(rowsOption(page, 20)).toHaveAttribute('aria-pressed', 'false');
  });

  test('Keyboard: Space selects the focused option too', async ({ page }) => {
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await openSettings(page);
    await rowsOption(page, 20).focus();
    await page.keyboard.press('ArrowRight');
    await expect(rowsOption(page, 50)).toBeFocused();
    await page.keyboard.press('Space');
    await expect(rowsOption(page, 50)).toHaveAttribute('aria-pressed', 'true');
  });

  test('The choice is kept across screens and reconnects', async ({ page }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await openSettings(page);
    await rowsOption(page, 50).click();
    await closeSettings(page);
    await rowLink(page, 'AAPL').click();
    await expect(page).toHaveURL(/\/stocks\/AAPL$/);
    await page.getByRole('link', { name: 'Markets', exact: true }).click();
    await openSettings(page);
    await expect(rowsOption(page, 50)).toHaveAttribute('aria-pressed', 'true');
    await closeSettings(page);

    spy.drop();
    await expect.poll(() => spy.connections).toBe(2);
    await expect(chip(page)).toHaveText('Live');
    await expect.poll(() => spy.framesOfType('config', 2).length).toBeGreaterThan(0);
    expect(spy.framesOfType('config', 2)[0]?.message.rowsPerTick).toBe(50);
    await openSettings(page);
    await expect(rowsOption(page, 50)).toHaveAttribute('aria-pressed', 'true');
  });
});

// ---------------------------------------------------------------------------------------------
// Stats readout

test.describe('Stats readout', () => {
  test('Live values: fps, p95 with one decimal, cells/s and msg/s of at least 5 after 3 s', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await expect(readout(page, 'fps')).toHaveText(/^[\d,]+$/, { timeout: 10_000 });
    await expect.poll(() => readoutNumber(page, 'fps'), { timeout: 6000 }).toBeGreaterThan(0);
    await expect(readout(page, 'p95')).toHaveText(/^\d+\.\d ms$/);
    await expect.poll(() => readoutNumber(page, 'cells/s'), { timeout: 6000 }).toBeGreaterThan(0);
    await expect
      .poll(() => readoutNumber(page, 'msg/s'), { timeout: 6000 })
      .toBeGreaterThanOrEqual(5);
  });

  test('Cells counted per updated row: 40 symbols updated in a second read 120 cells/s', async ({
    page,
  }) => {
    // A stand-in server: it answers each subscribe with a snapshot, and sends one batch of 40
    // rows when the test says so.
    const subscribed = new Set<string>();
    const stub: { send: ((message: unknown) => void) | null } = { send: null };
    await page.routeWebSocket(/\/ws\?v=1$/, (route) => {
      stub.send = (message) => route.send(JSON.stringify(message));
      route.send(JSON.stringify({ type: 'hello', version: 1, tickRate: 10, heartbeatMs: 30000 }));
      route.onMessage((raw) => {
        const message = JSON.parse(String(raw)) as { type: string; symbols?: string[] };
        if (message.type !== 'subscribe') return;
        const symbols = message.symbols ?? [];
        for (const s of symbols) subscribed.add(s);
        route.send(
          JSON.stringify({
            type: 'snapshot',
            quotes: symbols.map((symbol) => ({
              symbol,
              price: 100,
              change: 0,
              changePercent: 0,
              ts: 1000,
            })),
          }),
        );
      });
    });
    await page.setViewportSize({ width: 1280, height: 3200 });
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await expect.poll(() => subscribed.size).toBeGreaterThanOrEqual(40);
    await expect
      .poll(async () => Object.keys(await visiblePrices(page)).length)
      .toBeGreaterThan(44);
    // The window with the snapshot passes, then a quiet one reads 0.
    await expect.poll(() => readoutNumber(page, 'cells/s'), { timeout: 8000 }).toBe(0);

    // 40 of the rows on screen: only a row that is shown has a cell to update.
    const forty = Object.keys(await visiblePrices(page)).slice(0, 40);
    stub.send?.({
      type: 'quotes',
      seq: 1,
      quotes: forty.map((symbol) => ({
        symbol,
        price: 101,
        change: 1,
        changePercent: 1,
        ts: 2000,
      })),
    });
    await expect(readout(page, 'cells/s')).toHaveText('120', { timeout: 4000 });
  });

  test('Paused: cells/s reads 0 and msg/s at most 1', async ({ page }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await expect.poll(() => readoutNumber(page, 'msg/s'), { timeout: 8000 }).toBeGreaterThan(1);
    await pauseButton(page).click();
    await configSent(spy, (m) => m.paused === true);
    // Two seconds paused, then the readout refreshes: the values come from the paused second.
    await expect
      .poll(
        async () =>
          (await readoutNumber(page, 'cells/s')) === 0 && (await readoutNumber(page, 'msg/s')) <= 1,
        { timeout: 8000 },
      )
      .toBe(true);
  });

  test('The readout is not a live region', async ({ page }) => {
    await page.goto('/');
    await expect(readout(page, 'fps')).toHaveText(/^[\d,]+$/, { timeout: 10_000 });
    const live = await page.evaluate(() => {
      const dl = document.querySelector('dl');
      return {
        inside:
          dl?.closest(
            '[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"], [role="log"]',
          ) !== null,
        pills: document
          .querySelector('section[aria-label="Market summary"]')
          ?.closest(
            '[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"], [role="log"]',
          ),
      };
    });
    expect(live.inside).toBe(false);
    expect(live.pills ?? null).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// Market breadth gauge (the summary strip shows what the breadth pills showed)

test.describe('Market breadth gauge', () => {
  test('First values: config breadth 1000, then a share and three counts that add up to 1,000', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/?stocks=1000');
    await expect(chip(page)).toHaveText('Live');
    await expect.poll(() => spy.framesOfType('config').length).toBeGreaterThan(0);
    expect(spy.framesOfType('config')[0]?.message.breadth).toBe(1000);
    await expect.poll(async () => (await gaugeValues(page)) !== null, { timeout: 3000 }).toBe(true);
    const values = await gaugeValues(page);
    expect((values?.up ?? 0) + (values?.down ?? 0) + (values?.flat ?? 0)).toBe(1000);
    expect(values?.share).toBe(Math.round(((values?.up ?? 0) / 1000) * 100));
  });

  test('Size follows the list: picking 20,000 sends breadth 20000 and the counts add up to 20,000', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await expect.poll(async () => (await gaugeValues(page)) !== null, { timeout: 3000 }).toBe(true);
    const small = await gaugeValues(page);
    expect((small?.up ?? 0) + (small?.down ?? 0) + (small?.flat ?? 0)).toBe(151);

    await chooseStocks(page, '20000');
    await expect
      .poll(() => spy.framesOfType('config').some((f) => f.message.breadth === 20000))
      .toBe(true);
    await expect
      .poll(
        async () => {
          const values = await gaugeValues(page);
          return (values?.up ?? 0) + (values?.down ?? 0) + (values?.flat ?? 0);
        },
        { timeout: 4000 },
      )
      .toBe(20000);
  });

  test('Not on Markets: a stock page sends breadth 0, no breadth arrives for 2 s, no gauge', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await expect.poll(async () => (await gaugeValues(page)) !== null, { timeout: 3000 }).toBe(true);

    const frames = spy.framesOfType('config').length;
    await rowLink(page, 'AAPL').click();
    await expect(page).toHaveURL(/\/stocks\/AAPL$/);
    await expect
      .poll(() =>
        spy
          .framesOfType('config')
          .slice(frames)
          .some((f) => f.message.breadth === 0),
      )
      .toBe(true);
    const handled = await configSent(spy, (m) => m.breadth === 0);
    await expect.poll(() => Date.now() >= handled, { intervals: [50] }).toBe(true);
    await expectQuiet(
      () => spy.receivedOfType('breadth', handled).length,
      2000,
      'breadth messages',
    );
    await expect(summaryStrip(page)).toHaveCount(0);
  });

  test('Older server: the gauge shows "—" for 5 s and nothing else is affected', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    spy.holdBreadth = true;
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await expect(page.getByRole('cell', { name: PRICE }).first()).toBeVisible();
    await expectQuiet(
      async () => ((await gauge(page).innerText()).includes('—') ? 0 : 1),
      5000,
      'gauge left "—"',
    );
    await expect(gauge(page)).toContainText('— up');
    await expect(gauge(page)).toContainText('▲ —');
    await expect(gauge(page)).toContainText('▼ —');
    await expect(chip(page)).toHaveText('Live');
    await expect(page.getByRole('cell', { name: PRICE }).first()).toBeVisible();
  });
});

// ---------------------------------------------------------------------------------------------
// Navigation: the stock count follows the user

test.describe('The stock count follows the user between screens', () => {
  test('Generated stock from a large list: stocks in both links, the name on the page', async ({
    page,
    request,
  }) => {
    const last = await lastGenerated(request);
    await page.goto('/?stocks=20000');
    await expect(page.getByText(stocksText(20000))).toBeVisible({ timeout: 15_000 });
    await page.getByRole('textbox', { name: 'Search stocks' }).fill(last.symbol);
    await expect(rowLink(page, last.symbol)).toBeVisible();
    await rowLink(page, last.symbol).click();
    await expect.poll(() => where(page)).toBe(`/stocks/${last.symbol}?stocks=20000`);
    await expect(heading(page)).toHaveText(last.name);

    await page.getByRole('link', { name: 'Markets', exact: true }).click();
    await expect.poll(() => where(page)).toBe('/?stocks=20000');
    // Back restores the search that opened the page; without it all 20,000 are listed.
    await page.getByRole('textbox', { name: 'Search stocks' }).fill('');
    await expect(page.getByText(stocksText(20000))).toBeVisible();
  });

  test('Range and count together', async ({ page }) => {
    await page.goto('/stocks/AAPL?stocks=5000');
    await expect(heading(page)).toHaveText(/Apple/);
    await page.getByRole('tab', { name: /^Past week/ }).click();
    await expect.poll(() => where(page)).toBe('/stocks/AAPL?stocks=5000&range=1W');
  });

  test('Default count adds nothing', async ({ page }) => {
    await page.goto('/');
    await waitForRows(page);
    await rowLink(page, 'AAPL').click();
    await expect.poll(() => where(page)).toBe('/stocks/AAPL');
  });

  test('Stock outside the count: a generated symbol without stocks shows its page', async ({
    page,
    request,
  }) => {
    const generated = await lastGenerated(request);
    await page.goto(`/stocks/${generated.symbol}`);
    await expect(heading(page)).toHaveText(generated.name);
    await expect(page.getByRole('link', { name: 'Markets', exact: true })).toHaveAttribute(
      'href',
      '/',
    );
  });
});

// ---------------------------------------------------------------------------------------------
// Watchlist: outside the chosen stock count

test.describe('Watchlist outside the chosen stock count', () => {
  test('Hidden at 1,000, stored still, shown at 5,000', async ({ page, request }) => {
    const small = new Set((await universe(request, 1000)).map((s) => s.symbol));
    const big = await universe(request, 5000);
    const outside = bySymbol(big)
      .filter((s) => !small.has(s.symbol))
      .at(-1) as Stock;
    expect(small.has('AAPL')).toBe(true);
    await seedWatchlist(page, ['AAPL', outside.symbol]);

    await page.goto('/?view=watchlist&stocks=1000');
    await expect(rows(page)).toHaveCount(1);
    await expect(rowLink(page, 'AAPL')).toBeVisible();
    await expect(rowLink(page, outside.symbol)).toHaveCount(0);
    await expect(watchTab(page)).toHaveText(/Watchlist\s*1$/);
    const stored = await page.evaluate((key) => localStorage.getItem(key), WATCHLIST_KEY);
    expect(JSON.parse(stored ?? '{}').symbols).toEqual(['AAPL', outside.symbol]);

    await chooseStocks(page, '5000');
    await expect(rows(page)).toHaveCount(2, { timeout: 15_000 });
    await expect(rowLink(page, outside.symbol)).toBeVisible();
    await expect(watchTab(page)).toHaveText(/Watchlist\s*2$/);
  });
});

// ---------------------------------------------------------------------------------------------
// Stock list at 20,000: only the visible rows exist, and only they stream

test.describe('Only the visible rows at 20,000 stocks', () => {
  test('Fewer than 100 rows exist and the table has aria-rowcount 20,001', async ({ page }) => {
    await page.goto('/?stocks=20000');
    await expect(page.getByText(stocksText(20000))).toBeVisible({ timeout: 15_000 });
    await waitForRows(page);
    expect(await rows(page).count()).toBeLessThan(100);
    await expect(page.getByRole('table', { name: 'Stocks' })).toHaveAttribute(
      'aria-rowcount',
      '20001',
    );
  });

  test('Visible rows only: never more than three screens of rows are subscribed while scrolling', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/?stocks=20000');
    await expect(page.getByText(stocksText(20000))).toBeVisible({ timeout: 15_000 });
    await expect(chip(page)).toHaveText('Live');
    await expect.poll(() => spy.subscribed().length).toBeGreaterThan(0);

    const geometry = await page.evaluate(() => ({
      height: document.querySelector('section[aria-label="Stock list"]')?.clientHeight ?? 0,
      row: document.querySelector('tbody tr[aria-rowindex]')?.getBoundingClientRect().height ?? 60,
    }));
    const screen = Math.ceil(geometry.height / geometry.row);
    const limit = 3 * screen;

    // Scroll for 2 s at 3,000 px/s, watching what is subscribed after every step.
    let most = spy.subscribed().length;
    const box = await tableBox(page).boundingBox();
    await page.mouse.move((box?.x ?? 0) + 200, (box?.y ?? 0) + 200);
    const started = Date.now();
    while (Date.now() - started < 2000) {
      await page.mouse.wheel(0, 250);
      most = Math.max(most, spy.subscribed().length);
      await expect.poll(() => spy.subscribed().length).toBeGreaterThan(0);
      most = Math.max(most, spy.subscribed().length);
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    expect(await listScrollTop(page)).toBeGreaterThan(1000);
    expect(
      most,
      `subscribed at most ${limit} symbols (three screens of ${screen})`,
    ).toBeLessThanOrEqual(limit);
  });
});

// ---------------------------------------------------------------------------------------------
// Stream settings panel

test.describe('Stream settings panel', () => {
  const tick = (page: Page, rate: number) =>
    settingsPanel(page)
      .getByRole('group', { name: 'Updates per second' })
      .getByRole('button', { name: String(rate), exact: true });

  test('Open and change: a panel with focus inside shows 151, 20 % and 10; picking 60 sends a config and the button shows 60/s', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await expect(settingsButton(page)).toContainText('151 stocks · 10/s · 20%');
    await expect.poll(() => spy.framesOfType('config').length).toBe(1);

    await settingsButton(page).click();
    await expect(settingsPanel(page)).toBeVisible();
    expect(
      await page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null),
      'focus is inside the panel',
    ).toBe(true);
    await expect(stocksSelect(page)).toHaveValue('151');
    await expect(rowsOption(page, 20)).toHaveAttribute('aria-pressed', 'true');
    await expect(tick(page, 10)).toHaveAttribute('aria-pressed', 'true');

    await tick(page, 60).click();
    await expect.poll(() => spy.framesOfType('config').at(-1)?.message.tickRate).toBe(60);
    expect(spy.framesOfType('config')).toHaveLength(2);
    // The button sits behind the modal panel: read its label once the panel is closed.
    await closeSettings(page);
    await expect(settingsButton(page)).toContainText('60/s');
  });

  test('Pause and the stats readout stay in the header, not in the panel', async ({ page }) => {
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await openSettings(page);
    await expect(settingsPanel(page).getByRole('button', { name: 'Pause' })).toHaveCount(0);
    await expect(settingsPanel(page).getByText('msg/s')).toHaveCount(0);
    await closeSettings(page);
    await expect(pauseButton(page)).toBeVisible();
    await expect(readout(page, 'msg/s')).toBeVisible();
  });

  test('Close: Escape, the close button and a click outside close it and return focus to the button', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await settingsButton(page).click();
    await expect(settingsPanel(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(settingsPanel(page)).toBeHidden();
    await expect(settingsButton(page)).toBeFocused();

    await settingsButton(page).click();
    await settingsPanel(page).getByRole('button', { name: 'Close' }).click();
    await expect(settingsPanel(page)).toBeHidden();
    await expect(settingsButton(page)).toBeFocused();

    await settingsButton(page).click();
    await expect(settingsPanel(page)).toBeVisible();
    await page.mouse.click(100, 400);
    await expect(settingsPanel(page)).toBeHidden();
    await expect(settingsButton(page)).toBeFocused();
  });

  test('Prices keep moving: with the panel open for 2 s the readout shows messages/s above 0', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await openSettings(page);
    await expect.poll(() => readoutNumber(page, 'msg/s'), { timeout: 6000 }).toBeGreaterThan(0);
  });

  test('The panel is modal: the page behind it is not reachable by Tab', async ({ page }) => {
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await openSettings(page);
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      // The dialog library may pass focus through the page for a moment and hand it back to the
      // panel at once: read where it settles.
      await expect
        .poll(
          () =>
            page.evaluate(
              () =>
                document.activeElement?.closest('[role="dialog"]') !== null ||
                // The dialog library's own focus guards hand focus back to the panel.
                document.activeElement?.hasAttribute('data-base-ui-focus-guard') ||
                // After the last stop focus leaves the document (the browser's own chrome).
                document.activeElement === document.body ||
                `outside the panel: ${document.activeElement?.outerHTML.slice(0, 120)}`,
            ),
          { message: `focus after ${i + 1} Tab presses is in the panel`, timeout: 1000 },
        )
        .toBe(true);
    }
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test('Phone: the panel covers the width, every option takes 40 px taps and nothing scrolls sideways', async ({
      page,
    }) => {
      await page.goto('/');
      await expect(chip(page)).toHaveText('Live');
      await openSettings(page);
      const panel = await settingsPanel(page).boundingBox();
      expect(panel?.width ?? 0).toBeGreaterThanOrEqual(374);
      const options = settingsPanel(page).getByRole('group').getByRole('button');
      const total = await options.count();
      expect(total).toBeGreaterThanOrEqual(7);
      for (let i = 0; i < total; i++) {
        expect
          .soft((await options.nth(i).boundingBox())?.height ?? 0, `option ${i}`)
          .toBeGreaterThanOrEqual(40);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        375,
      );
    });
  });
});

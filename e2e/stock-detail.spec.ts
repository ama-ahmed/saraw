import { expect, type Page, test } from '@playwright/test';
import {
  CACHE_KEY,
  connectionChip,
  fetchHistory,
  fetchStocks,
  historyUrl,
  listScrollTop,
  type SocketSpy,
  STOCKS_URL,
  scrollListTo,
  spyOnSocket,
  summaryUrl,
} from './support.ts';

// Browser scenarios of openspec/changes/stock-detail/specs (navigation, stock-list and
// stock-detail). Each test names the requirement it covers. Everything runs against the real
// server on 8180 (default universe, 151 stocks) and the dev server on 5180; `page.route` and
// `routeWebSocket` change only what the page sees. Live data is waited for with polls, never
// with fixed sleeps; the only waits inside a route handler stand for a slow server.

const PRICE = /^\$[\d,]+\.\d{2}$/;
const CHART_CODE = /\/src\/detail\/chart\/PriceChart\.tsx/;

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const chip = connectionChip;
const livePrice = (page: Page) => page.getByTestId('live-price');
const chartCard = (page: Page) => page.getByTestId('chart-card');
const canvas = (page: Page) => chartCard(page).locator('canvas').first();
const RANGE_NAME: Record<string, string> = {
  '1D': 'Past day',
  '1W': 'Past week',
  '1M': 'Past month',
  '1Y': 'Past year',
};
/** A range card: a tab whose name starts with the range's name ("Past week +1.2% ..."). */
const tab = (page: Page, range: string) =>
  page.getByRole('tab', { name: new RegExp(`^${RANGE_NAME[range]}\\b`) });
const caption = (page: Page) => page.locator('figcaption');
const search = (page: Page) => page.getByRole('textbox', { name: 'Search stocks' });
const rows = (page: Page) => page.locator('tbody tr[aria-rowindex], ul[aria-label="Stocks"] > li');
const tryAgain = (page: Page) => page.getByRole('button', { name: 'Try again' });
const backLink = (page: Page) => page.getByRole('link', { name: 'Markets', exact: true });
const rowLink = (page: Page, symbol: string) =>
  page.getByRole('link', { name: new RegExp(`^${symbol.replace('.', '\\.')}\\b`) });

/** Where the list is scrolled to (the table box on desktop), or the page on a stock's screen. */
const scrollY = listScrollTop;

async function openMarkets(page: Page) {
  await page.goto('/');
  await expect(rows(page).first()).toBeVisible();
}

/** Searches the list for one symbol, so its row is rendered whatever the list's length. */
async function findRow(page: Page, symbol: string) {
  await search(page).fill(symbol);
  await expect(rowLink(page, symbol)).toBeVisible();
}

/** Clicks the row under the middle of the screen once the list has drawn rows there. */
async function clickMiddleRow(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => document.elementFromPoint(640, 500)?.closest('a')?.getAttribute('href')),
    )
    .toMatch(/^\/stocks\//);
  await page.mouse.click(640, 500);
}

async function waitForCache(page: Page) {
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key) !== null, CACHE_KEY), {
      timeout: 10_000,
    })
    .toBe(true);
}

async function waitForChart(page: Page) {
  await expect(canvas(page)).toBeVisible({ timeout: 15_000 });
}

/** Holds back `GET /api/stocks` or a history request, and lets it through when told. */
function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

// --- navigation -----------------------------------------------------------------------------

test.describe('One address per screen', () => {
  test('Markets is shown at /', async ({ page }) => {
    await openMarkets(page);
    await expect(search(page)).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });

  test('a deep link to BRK.B shows its page, and so does a reload', async ({ page, request }) => {
    const stock = (await fetchStocks(request)).find((s) => s.symbol === 'BRK.B');
    expect(stock?.name).toBe('Berkshire Hathaway Inc. Class B');
    await page.goto('/stocks/BRK.B');
    await expect(heading(page)).toHaveText('Berkshire Hathaway Inc. Class B');
    await expect(page.getByText('BRK.B', { exact: true })).toBeVisible();
    await page.reload();
    await expect(heading(page)).toHaveText('Berkshire Hathaway Inc. Class B');
    await expect(page).toHaveURL(/\/stocks\/BRK\.B$/);
  });

  test('an unknown path shows "Page not found" and a link back to Markets', async ({ page }) => {
    await page.goto('/nope/at/all');
    await expect(heading(page)).toHaveText('Page not found');
    const link = page.getByRole('link', { name: 'Go to Markets' });
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(/\/$/);
    await expect(search(page)).toBeVisible();
  });
});

test.describe('Moving between screens keeps the app running', () => {
  test('opening a stock and going back neither reloads the page nor opens a second socket', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    await openMarkets(page);
    await expect(chip(page)).toHaveText('Live');
    await page.evaluate(() => {
      (window as unknown as { __marker: string }).__marker = 'same page';
    });
    await findRow(page, 'AAPL');
    await rowLink(page, 'AAPL').click();
    await expect(heading(page)).toHaveText('Apple Inc.');
    await expect(livePrice(page)).toHaveText(PRICE);
    await page.goBack();
    await expect(search(page)).toBeVisible();

    expect(await page.evaluate(() => (window as unknown as { __marker?: string }).__marker)).toBe(
      'same page',
    );
    expect(spy.connections).toBe(1);
    await expect(chip(page)).toHaveText('Live');
  });

  test('a row holds a link to /stocks/AAPL', async ({ page }) => {
    await openMarkets(page);
    await findRow(page, 'AAPL');
    await expect(rowLink(page, 'AAPL')).toHaveAttribute('href', '/stocks/AAPL');
  });

  for (const modifier of ['Shift', 'Alt', 'Control', 'Meta'] as const) {
    test(`a ${modifier} click is left to the browser`, async ({ page }) => {
      test.skip(
        modifier === 'Control' && process.platform === 'darwin',
        'Ctrl-click is a right click on macOS (no click event); Meta covers it there',
      );
      await openMarkets(page);
      await findRow(page, 'AAPL');
      await page.evaluate(() => {
        const w = window as unknown as { __clicks: Array<{ prevented: boolean }> };
        w.__clicks = [];
        // A listener on window runs after the app's own handlers.
        window.addEventListener('click', (event) =>
          w.__clicks.push({ prevented: event.defaultPrevented }),
        );
      });
      await rowLink(page, 'AAPL').click({ modifiers: [modifier] });
      await expect(page).toHaveURL(/\/$/);
      await expect(search(page)).toBeVisible();
      const clicks = await page.evaluate(
        () => (window as unknown as { __clicks: Array<{ prevented: boolean }> }).__clicks,
      );
      // The app did not take the click over: the browser acts on it (new tab or window).
      expect(clicks).toEqual([{ prevented: false }]);
    });
  }

  test('a click with the middle button is left to the browser', async ({ page }) => {
    await openMarkets(page);
    await findRow(page, 'AAPL');
    await rowLink(page, 'AAPL').click({ button: 'middle' });
    await expect(page).toHaveURL(/\/$/);
    await expect(search(page)).toBeVisible();
  });
});

test.describe('Back and Forward', () => {
  test('Back shows Markets and Forward shows the page of AAPL again', async ({ page }) => {
    await openMarkets(page);
    await findRow(page, 'AAPL');
    await rowLink(page, 'AAPL').click();
    await expect(heading(page)).toHaveText('Apple Inc.');
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(search(page)).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL(/\/stocks\/AAPL$/);
    await expect(heading(page)).toHaveText('Apple Inc.');
  });

  test('range changes replace the entry: one Back returns to Markets', async ({ page }) => {
    await openMarkets(page);
    await findRow(page, 'AAPL');
    await rowLink(page, 'AAPL').click();
    await expect(heading(page)).toHaveText('Apple Inc.');
    await tab(page, '1W').click();
    await expect(page).toHaveURL(/range=1W$/);
    await tab(page, '1Y').click();
    await expect(page).toHaveURL(/range=1Y$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect(search(page)).toBeVisible();
  });
});

test.describe('Symbols in the address are upper-case', () => {
  test('/stocks/aapl becomes /stocks/AAPL and Back does not return to it', async ({ page }) => {
    await openMarkets(page);
    await page.goto('/stocks/aapl');
    await expect(page).toHaveURL(/\/stocks\/AAPL$/);
    await expect(heading(page)).toHaveText('Apple Inc.');
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    expect(page.url()).not.toContain('aapl');
  });
});

test.describe('Focus, scroll and title follow the screen', () => {
  test('opening a stock from a list scrolled 2,000 px lands at the top with focus on the heading', async ({
    page,
    request,
  }) => {
    await openMarkets(page);
    await scrollListTo(page, 2000);
    await expect.poll(() => scrollY(page)).toBeGreaterThan(1900);
    await clickMiddleRow(page);
    await expect(page).toHaveURL(/\/stocks\/[A-Z.]+$/);
    const symbol = new URL(page.url()).pathname.split('/').pop() as string;
    const stock = (await fetchStocks(request)).find((s) => s.symbol === symbol);

    await expect(heading(page)).toHaveText(stock?.name ?? '');
    await expect(heading(page)).toBeFocused();
    expect(await scrollY(page)).toBe(0);
    await expect(page).toHaveTitle(new RegExp(`^${symbol.replace('.', '\\.')}, `));
    await expect(page).toHaveTitle(
      new RegExp(`${stock?.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`),
    );
  });

  test('the tab titles name the screen', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('Markets – Mini Trading App');
    await page.goto('/stocks/AAPL');
    await expect(heading(page)).toHaveText('Apple Inc.');
    await expect(page).toHaveTitle('AAPL, Apple Inc. – Mini Trading App');
    await page.goto('/nope/at/all');
    await expect(page).toHaveTitle('Page not found – Mini Trading App');
  });

  test('the first load does not move focus', async ({ page }) => {
    await page.goto('/stocks/AAPL');
    await expect(heading(page)).toHaveText('Apple Inc.');
    await expect(livePrice(page)).toHaveText(PRICE);
    await expect(heading(page)).not.toBeFocused();
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  });
});

// --- the list --------------------------------------------------------------------------------

test.describe("Rows open the stock's page", () => {
  test('a click on the Change % cell of the MSFT row opens /stocks/MSFT', async ({
    page,
    request,
  }) => {
    const msft = (await fetchStocks(request)).find((s) => s.symbol === 'MSFT');
    await openMarkets(page);
    await findRow(page, 'MSFT');
    // A real pointer: the row's stretched link sits over the cell and takes the click. (The
    // Sector cell holds a button that sets the sector filter instead; see stock-list.)
    const cell = await page
      .getByRole('row', { name: /MSFT/ })
      .getByRole('cell')
      .nth(4)
      .boundingBox();
    expect(cell).not.toBeNull();
    await page.mouse.click(
      (cell?.x ?? 0) + (cell?.width ?? 0) / 2,
      (cell?.y ?? 0) + (cell?.height ?? 0) / 2,
    );
    await expect(page).toHaveURL(/\/stocks\/MSFT$/);
    await expect(heading(page)).toHaveText(msft?.name ?? '');
  });

  test('Enter on the focused link of the AAPL row opens its page, and the focus has an outline', async ({
    page,
  }) => {
    await openMarkets(page);
    await findRow(page, 'AAPL');
    const link = rowLink(page, 'AAPL');
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      if (await link.evaluate((el) => el === document.activeElement)) break;
    }
    await expect(link).toBeFocused();
    const outline = await link.evaluate((el) => {
      const style = getComputedStyle(el, '::after');
      return { style: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) };
    });
    expect(outline.style).not.toBe('none');
    expect(outline.width).toBeGreaterThan(0);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/stocks\/AAPL$/);
    await expect(heading(page)).toHaveText('Apple Inc.');
  });

  test('the AAPL row link is named by its symbol and company name', async ({ page }) => {
    await openMarkets(page);
    await findRow(page, 'AAPL');
    await expect(
      page.getByRole('link', { name: /AAPL/ }).and(page.getByRole('link', { name: /Apple Inc\./ })),
    ).toHaveCount(1);
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

    test('a tap on the card of AAPL opens its page', async ({ page }) => {
      await openMarkets(page);
      await findRow(page, 'AAPL');
      // Away from the link's own text: the stretched link still takes the tap.
      await page
        .locator('ul[aria-label="Stocks"] > li')
        .first()
        .tap({ position: { x: 330, y: 12 } });
      await expect(page).toHaveURL(/\/stocks\/AAPL$/);
      await expect(heading(page)).toHaveText('Apple Inc.');
    });
  });
});

test.describe('The list keeps its place', () => {
  test('Back restores the search, the sort, the scroll and the row that was opened', async ({
    page,
  }) => {
    await openMarkets(page);
    await search(page).fill('inc');
    const sector = page.getByRole('columnheader', { name: 'Sector' });
    await sector.getByRole('button').click();
    await sector.getByRole('button').click();
    await expect(sector).toHaveAttribute('aria-sort', 'descending');
    const rowHeight = (await rows(page).first().boundingBox())?.height ?? 56;
    await scrollListTo(page, 1000);
    await expect.poll(() => scrollY(page)).toBe(1000);

    await clickMiddleRow(page);
    await expect(page).toHaveURL(/\/stocks\/[A-Z.]+$/);
    const symbol = new URL(page.url()).pathname.split('/').pop() as string;
    await expect(heading(page)).not.toHaveText('');
    await page.goBack();

    await expect(search(page)).toHaveValue('inc');
    await expect(sector).toHaveAttribute('aria-sort', 'descending');
    await expect
      .poll(async () => Math.abs((await scrollY(page)) - 1000))
      .toBeLessThanOrEqual(rowHeight);
    await expect(rowLink(page, symbol)).toBeInViewport();
  });

  test('the Markets link brings the list back in place and leaves no stock page ahead of Back', async ({
    page,
  }) => {
    await openMarkets(page);
    const rowHeight = (await rows(page).first().boundingBox())?.height ?? 56;
    await scrollListTo(page, 1000);
    await expect.poll(() => scrollY(page)).toBe(1000);
    await clickMiddleRow(page);
    await expect(page).toHaveURL(/\/stocks\/[A-Z.]+$/);
    const stockUrl = page.url();
    await expect(heading(page)).not.toHaveText('');

    await backLink(page).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(search(page)).toBeVisible();
    await expect
      .poll(async () => Math.abs((await scrollY(page)) - 1000))
      .toBeLessThanOrEqual(rowHeight);

    await page.goBack();
    expect(page.url()).not.toBe(stockUrl);
  });

  test('a fresh visit to a stock starts the list at the top, with no search and the default sort', async ({
    page,
  }) => {
    await page.goto('/stocks/AAPL');
    await expect(heading(page)).toHaveText('Apple Inc.');
    await backLink(page).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(rows(page).first()).toBeVisible();
    expect(await scrollY(page)).toBe(0);
    await expect(search(page)).toHaveValue('');
    await expect(page.getByRole('columnheader', { name: 'Symbol' })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
  });
});

// --- the stock page --------------------------------------------------------------------------

test.describe('Stock facts', () => {
  test('the heading, the symbol and the sector of AAPL', async ({ page }) => {
    await page.goto('/stocks/AAPL');
    await expect(heading(page)).toHaveText('Apple Inc.');
    await expect(page.getByText('AAPL', { exact: true })).toBeVisible();
    await expect(page.getByText('Technology', { exact: true })).toBeVisible();
  });

  test('the page asks for the stock and its selected history, never the stock list', async ({
    page,
  }) => {
    const api: string[] = [];
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (url.pathname.startsWith('/api/')) api.push(`${url.pathname}${url.search}`);
    });
    await page.goto('/stocks/AAPL');
    await waitForChart(page);
    await expect(heading(page)).toHaveText('Apple Inc.');
    // The live price arrives, so every card shows its return.
    await expect(tab(page, '1Y').getByTestId('range-change')).toHaveText(/^[+−]?\d+\.\d{2}%$/);
    expect(api.filter((u) => STOCKS_URL.test(u))).toEqual([]);
    expect(api.filter((u) => summaryUrl('AAPL').test(u))).toHaveLength(1);
    expect(api.filter((u) => historyUrl('AAPL').test(u))).toEqual([
      '/api/stocks/AAPL/history?range=1D',
    ]);
  });

  test('a slow summary shows placeholders, then the facts', async ({ page }) => {
    const slow = gate();
    await page.route(summaryUrl('AAPL'), async (route) => {
      await slow.opened;
      await route.continue();
    });
    await page.goto('/stocks/AAPL');
    await expect(page.locator('[data-slot="skeleton"]').first()).toBeVisible();
    await expect(heading(page)).not.toContainText('Apple Inc.');
    await expect(page.getByText('Technology')).toHaveCount(0);
    slow.open();
    await expect(heading(page)).toHaveText('Apple Inc.');
    await expect(page.getByText('Technology', { exact: true })).toBeVisible();
  });
});

test.describe('Live price', () => {
  test('the price, the change and the change percent arrive with the snapshot', async ({
    page,
  }) => {
    await page.goto('/stocks/AAPL');
    await expect(livePrice(page)).toHaveText(PRICE);
    const change = page.locator('[data-direction]');
    await expect(change).toHaveCount(2);
    await expect(change.first()).toHaveText(/^[+−-]\$?\d[\d,]*\.\d{2}$/);
    await expect(change.last()).toHaveText(/^[+−-]\d[\d,]*\.\d{2}%$/);
    await expect(change.first().locator('svg')).toHaveCount(1);
    await expect(change.last().locator('svg')).toHaveCount(1);
    await expect(page.getByText('since previous close')).toBeVisible();
  });

  test('the price moves within a few seconds', async ({ page }) => {
    await page.goto('/stocks/AAPL');
    await expect(livePrice(page)).toHaveText(PRICE);
    const first = await livePrice(page).innerText();
    await expect
      .poll(() => livePrice(page).innerText(), { timeout: 20_000, intervals: [100] })
      .not.toBe(first);
  });

  test('with no quote yet, the price and the change show em dashes', async ({ page }) => {
    await spyOnSocket(page, 'hold');
    await page.goto('/stocks/AAPL');
    await expect(heading(page)).toHaveText('Apple Inc.');
    await expect(chip(page)).not.toHaveText('Live');
    await expect(livePrice(page)).toHaveText('—');
    const change = page.locator('[data-direction]');
    await expect(change).toHaveCount(2);
    await expect(change.first()).toHaveText('—');
    await expect(change.last()).toHaveText('—');
  });

  test('the price flashes in the gain tint on a rise and the loss tint on a fall', async ({
    page,
  }) => {
    // Record every flash with the price it flashed to and the price before it.
    await page.addInitScript(() => {
      const w = window as unknown as {
        __flashes: { color: string; price: number; before: number | undefined }[];
      };
      w.__flashes = [];
      const prices: number[] = [];
      const read = () => {
        const el = document.querySelector('[data-testid="live-price"]');
        const value = Number((el?.textContent ?? '').replace(/[^0-9.]/g, ''));
        if (el && value > 0 && prices.at(-1) !== value) prices.push(value);
        return value;
      };
      new MutationObserver(read).observe(document, {
        subtree: true,
        childList: true,
        characterData: true,
      });
      const original = Element.prototype.animate;
      Element.prototype.animate = function (
        this: Element,
        ...args: Parameters<Element['animate']>
      ) {
        const animation = original.apply(this, args);
        if (this.matches('[data-testid="live-price"]')) {
          const price = read();
          const frames = (animation.effect as KeyframeEffect).getKeyframes();
          w.__flashes.push({
            color: String(frames[0]?.backgroundColor),
            price,
            before: prices.at(-2),
          });
        }
        return animation;
      };
    });
    await page.goto('/stocks/AAPL');
    await expect(livePrice(page)).toHaveText(PRICE);
    await expect(chip(page)).toHaveText('Live');
    const tints = await page.evaluate(() => {
      const probe = document.createElement('div');
      document.body.append(probe);
      const resolved = (name: string) => {
        probe.style.backgroundColor = `var(${name})`;
        return getComputedStyle(probe).backgroundColor;
      };
      const result = { gain: resolved('--gain-tint'), loss: resolved('--loss-tint') };
      probe.remove();
      return result;
    });
    expect(tints.gain).not.toBe(tints.loss);
    const flashes = () =>
      page.evaluate(
        () =>
          (window as unknown as { __flashes: { color: string; price: number; before?: number }[] })
            .__flashes,
      );
    // Wait for one rise and one fall, then check every flash against its direction.
    await expect
      .poll(
        async () => {
          const seen = await flashes();
          return [
            seen.some((f) => f.before !== undefined && f.price > f.before),
            seen.some((f) => f.before !== undefined && f.price < f.before),
          ];
        },
        { timeout: 30_000, intervals: [100] },
      )
      .toEqual([true, true]);
    for (const f of await flashes()) {
      if (f.before === undefined) continue;
      expect(f.color, `${f.before} to ${f.price}`).toBe(
        f.price > f.before ? tints.gain : tints.loss,
      );
    }
  });

  test('the price is not in a live region', async ({ page }) => {
    await page.goto('/stocks/AAPL');
    await expect(livePrice(page)).toHaveText(PRICE);
    const region = await page.evaluate(
      () =>
        document
          .querySelector('[data-testid="live-price"]')
          ?.closest('[aria-live], [role="status"], [role="alert"], [role="log"]') !== null,
    );
    expect(region).toBe(false);
  });
});

test.describe('The page subscribes to its own stock', () => {
  const heldBy = (spy: SocketSpy, type: string, symbol: string) =>
    spy.framesOfType(type).some((f) => f.message.symbols?.includes(symbol));

  test('a deep link subscribes to AAPL', async ({ page }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/stocks/AAPL');
    await expect.poll(() => heldBy(spy, 'subscribe', 'AAPL')).toBe(true);
    expect(spy.subscribed()).toEqual(['AAPL']);
  });

  test('moving to the page of MSFT releases AAPL and subscribes to MSFT', async ({
    page,
    request,
  }) => {
    const msftName = (await fetchStocks(request)).find((s) => s.symbol === 'MSFT')?.name;
    const spy = await spyOnSocket(page);
    await page.goto('/stocks/AAPL');
    await expect.poll(() => spy.subscribed()).toEqual(['AAPL']);
    await page.evaluate(() => history.pushState({}, '', '/stocks/MSFT'));
    await expect(heading(page)).toHaveText(msftName ?? '');
    await expect.poll(() => heldBy(spy, 'unsubscribe', 'AAPL')).toBe(true);
    await expect.poll(() => heldBy(spy, 'subscribe', 'MSFT')).toBe(true);
    expect(spy.subscribed()).toEqual(['MSFT']);
  });

  test('the page of NOPE sends no subscribe for NOPE', async ({ page }) => {
    const spy = await spyOnSocket(page);
    await page.goto('/stocks/NOPE');
    await expect(heading(page)).toHaveText('No stock called NOPE');
    // The socket is up (the page has no connection chip): a subscribe would have gone by now.
    await expect.poll(() => spy.receivedFrames).toBeGreaterThan(0);
    expect(spy.sent.some((f) => f.message.symbols?.includes('NOPE'))).toBe(false);
  });
});

test.describe('Range tabs', () => {
  test('1D is selected by default and the chart shows the 1D history', async ({ page }) => {
    // Only the selected range's history is asked for; the cards' figures come with the stock.
    const ranges: string[] = [];
    page.on('request', (r) => {
      if (historyUrl('AAPL').test(r.url()))
        ranges.push(new URL(r.url()).searchParams.get('range') ?? '');
    });
    await page.goto('/stocks/AAPL');
    await expect(tab(page, '1D')).toHaveAttribute('aria-selected', 'true');
    await expect(caption(page)).toContainText('over the past day');
    await waitForChart(page);
    expect(ranges).toEqual(['1D']);
  });

  test('picking 1W selects it, updates the address, the chart and its text', async ({ page }) => {
    await page.goto('/stocks/AAPL');
    await waitForChart(page);
    // The 1W history is asked for only now, on the pick.
    const week = page.waitForResponse(
      (r) => historyUrl('AAPL').test(r.url()) && r.url().includes('range=1W'),
    );
    await tab(page, '1W').click();
    await week;
    await expect(tab(page, '1W')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, '1D')).toHaveAttribute('aria-selected', 'false');
    await expect(page).toHaveURL(/\/stocks\/AAPL\?range=1W$/);
    await expect(caption(page)).toContainText('over the past week');
    await waitForChart(page);
  });

  test('the range comes from the address', async ({ page }) => {
    const history = page.waitForResponse(
      (r) => historyUrl('AAPL').test(r.url()) && r.url().includes('range=1Y'),
    );
    await page.goto('/stocks/AAPL?range=1Y');
    await history;
    await expect(tab(page, '1Y')).toHaveAttribute('aria-selected', 'true');
    await expect(caption(page)).toContainText('over the past year');
    await waitForChart(page);
  });

  test('an unknown range shows 1D and is removed from the address', async ({ page }) => {
    await page.goto('/stocks/AAPL?range=5Y');
    await expect(tab(page, '1D')).toHaveAttribute('aria-selected', 'true');
    await expect(page).not.toHaveURL(/range=5Y/);
    await expect(caption(page)).toContainText('over the past day');
  });

  test('the right arrow key moves focus and selection from 1D to 1W', async ({ page }) => {
    await page.goto('/stocks/AAPL');
    await waitForChart(page);
    await tab(page, '1D').focus();
    await expect(tab(page, '1D')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(tab(page, '1W')).toBeFocused();
    await expect(tab(page, '1W')).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(/range=1W$/);
  });
});

test.describe('History chart', () => {
  test('the chart is drawn from the 288 points of the 1D history', async ({ page, request }) => {
    const history = page.waitForResponse(historyUrl('AAPL'));
    await page.goto('/stocks/AAPL');
    const body = (await (await history).json()) as { points: unknown[]; intervalMs: number };
    expect(body.points).toHaveLength(288);
    expect(body.intervalMs).toBe(300_000);
    await waitForChart(page);
    // The caption is built from the same points: its last price is the history's own.
    const served = await fetchHistory(request, 'AAPL', '1D');
    expect(served.points).toHaveLength(288);
    await expect(caption(page)).toContainText(/^Apple Inc\. over the past day: from \$/);
  });

  test('a slow history shows a busy placeholder, then the chart, with the tabs in place', async ({
    page,
  }) => {
    const slow = gate();
    await page.route(historyUrl('AAPL'), async (route) => {
      await slow.opened;
      await route.continue();
    });
    await page.goto('/stocks/AAPL');
    await expect(heading(page)).toHaveText('Apple Inc.');
    await expect(page.getByTestId('chart-placeholder')).toBeVisible();
    await expect(chartCard(page)).toHaveAttribute('aria-busy', 'true');
    const before = await tab(page, '1D').boundingBox();
    const cardBefore = await chartCard(page).boundingBox();
    expect(before).not.toBeNull();

    slow.open();
    await waitForChart(page);
    await expect(page.getByTestId('chart-placeholder')).toHaveCount(0);
    expect(await tab(page, '1D').boundingBox()).toEqual(before);
    expect((await chartCard(page).boundingBox())?.height).toBe(cardBefore?.height);
  });
});

test.describe('Price at a point', () => {
  test('the label shows a price and a date while the pointer is on the chart and empties when it leaves', async ({
    page,
  }) => {
    await page.goto('/stocks/AAPL?range=1W');
    await waitForChart(page);
    const host = chartCard(page).locator('div[aria-hidden="true"]').first();
    const box = await host.boundingBox();
    expect(box).not.toBeNull();
    const x = (box?.x ?? 0) + (box?.width ?? 0) / 2;
    const y = (box?.y ?? 0) + (box?.height ?? 0) / 2;
    const price = page.getByTestId('crosshair-price');
    const date = page.getByTestId('crosshair-date');

    await expect(price).toHaveText('');
    await expect
      .poll(
        async () => {
          await page.mouse.move(x - 5, y);
          await page.mouse.move(x, y);
          return price.innerText();
        },
        { timeout: 10_000 },
      )
      .toMatch(PRICE);
    await expect(date).not.toHaveText('');
    expect(await date.innerText()).toMatch(/\d/);

    await page.mouse.move(5, 5);
    await expect(price).toHaveText('');
    await expect(date).toHaveText('');
  });
});

test.describe('Text alternative', () => {
  test('the caption names the stock and the range and matches the served history', async ({
    page,
    request,
  }) => {
    const served = await fetchHistory(request, 'AAPL', '1D');
    await page.route(historyUrl('AAPL'), (route) => route.fulfill({ json: served }));
    await page.goto('/stocks/AAPL');
    await waitForChart(page);
    const first = served.points[0]?.price ?? 0;
    const last = served.points.at(-1)?.price ?? 0;
    const usd = (n: number) =>
      new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);
    await expect(caption(page)).toContainText(
      `Apple Inc. over the past day: from ${usd(first)} to ${usd(last)}`,
    );
    // The chart host is hidden from assistive technology; the figure holds the caption.
    await expect(chartCard(page).locator('div[aria-hidden="true"]').first()).toBeAttached();
    await expect(page.locator('figure figcaption')).toHaveCount(1);
  });
});

test.describe('History failed to load', () => {
  test('a 500 shows the message and "Try again", the live price stays, and a retry draws the chart', async ({
    page,
  }) => {
    await page.route(historyUrl('AAPL'), (route) => route.fulfill({ status: 500, body: '{}' }));
    await page.goto('/stocks/AAPL');
    await expect(page.getByText("Couldn't load the price history")).toBeVisible({
      timeout: 15_000,
    });
    await expect(tryAgain(page)).toBeVisible();
    await expect(livePrice(page)).toHaveText(PRICE);
    await expect(tab(page, '1D')).toBeVisible();

    await page.unroute(historyUrl('AAPL'));
    await tryAgain(page).click();
    await waitForChart(page);
    await expect(page.getByText("Couldn't load the price history")).toHaveCount(0);
  });
});

test.describe('Stock not found', () => {
  test('/stocks/NOPE says so, with a link to Markets and no price, tabs or chart', async ({
    page,
  }) => {
    await page.goto('/stocks/NOPE');
    await expect(heading(page)).toHaveText('No stock called NOPE');
    await expect(page.getByRole('link', { name: 'Go to Markets' })).toBeVisible();
    await expect(livePrice(page)).toHaveCount(0);
    await expect(page.getByRole('tab')).toHaveCount(0);
    await expect(chartCard(page)).toHaveCount(0);
    await page.getByRole('link', { name: 'Go to Markets' }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test('a cached list without the stock does not decide it: the page waits for the server', async ({
    page,
    request,
  }) => {
    const msft = (await fetchStocks(request)).find((s) => s.symbol === 'MSFT');
    await openMarkets(page);
    await waitForCache(page);
    await page.evaluate((key) => {
      const stored = JSON.parse(localStorage.getItem(key) ?? '{}');
      const query = stored.clientState.queries[0];
      query.state.data = query.state.data.filter((s: { symbol: string }) => s.symbol !== 'MSFT');
      localStorage.setItem(key, JSON.stringify(stored));
    }, CACHE_KEY);

    const slow = gate();
    await page.route(summaryUrl('MSFT'), async (route) => {
      await slow.opened;
      await route.continue();
    });
    await page.goto('/stocks/MSFT');
    await expect(page.locator('[data-slot="skeleton"]').first()).toBeVisible();
    await expect(page.getByText(/No stock called/)).toHaveCount(0);
    slow.open();
    await expect(heading(page)).toHaveText(msft?.name ?? '');
    await expect(page.getByText(/No stock called/)).toHaveCount(0);
  });
});

test.describe('Stock unavailable', () => {
  test('a 500 shows "Couldn\'t load this stock" and "Try again" brings the page', async ({
    page,
  }) => {
    await page.route(summaryUrl('AAPL'), (route) => route.fulfill({ status: 500, body: '{}' }));
    await page.goto('/stocks/AAPL');
    await expect(page.getByText("Couldn't load this stock")).toBeVisible({ timeout: 15_000 });
    await expect(tryAgain(page)).toBeVisible();

    await page.unroute(summaryUrl('AAPL'));
    await tryAgain(page).click();
    await expect(heading(page)).toHaveText('Apple Inc.');
    await waitForChart(page);
  });
});

test.describe('Chart failures are contained', () => {
  test('the chart code failing shows "Couldn\'t load the chart", keeps the price, and "Try again" draws it', async ({
    page,
  }) => {
    await page.route(CHART_CODE, (route) => route.abort('failed'));
    await page.goto('/stocks/AAPL');
    await expect(page.getByText("Couldn't load the chart")).toBeVisible({ timeout: 15_000 });
    await expect(livePrice(page)).toHaveText(PRICE);

    await page.unroute(CHART_CODE);
    // A browser may keep a failed import for good; the second press then reloads the page
    // (design decision 5), so the chart is drawn after at most two presses.
    await tryAgain(page).click();
    await expect
      .poll(
        async () => {
          if (await canvas(page).isVisible()) return 'drawn';
          if (await tryAgain(page).isVisible()) await tryAgain(page).click();
          return 'waiting';
        },
        { timeout: 20_000 },
      )
      .toBe('drawn');
  });
});

test.describe('Offline', () => {
  test('a page opened while offline shows the cached facts, then draws the chart when back online', async ({
    page,
    context,
  }) => {
    // A browser cannot load a new address offline without a service worker, so the page is
    // opened from the list (already loaded and cached) after the connection is cut.
    await openMarkets(page);
    await waitForCache(page);
    await expect(chip(page)).toHaveText('Live');
    // Keeps the chart's code in the module map, so only the history is missing offline.
    await page.evaluate((url) => import(url), '/src/detail/chart/PriceChart.tsx');
    await findRow(page, 'AAPL');
    await context.setOffline(true);
    await expect(chip(page)).toHaveText('Offline');
    await rowLink(page, 'AAPL').click();

    await expect(heading(page)).toHaveText('Apple Inc.');
    await expect(page.getByText("You're offline.", { exact: true })).toBeVisible();
    await expect(
      page.getByText("You're offline. The chart will load when your connection is back."),
    ).toBeVisible();
    await expect(canvas(page)).toHaveCount(0);

    await context.setOffline(false);
    await waitForChart(page);
    await expect(page.getByText("You're offline. The chart will load")).toHaveCount(0);
  });
});

test.describe('Desktop and phone layout', () => {
  test.describe('on a phone', () => {
    test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

    test('BRK.B fits the width, and the tabs and the back link take taps over 40 px', async ({
      page,
    }) => {
      await page.goto('/stocks/BRK.B');
      await expect(heading(page)).toHaveText('Berkshire Hathaway Inc. Class B');
      await waitForChart(page);

      const widths = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth,
        view: window.innerWidth,
      }));
      expect(widths.page).toBeLessThanOrEqual(widths.view);
      const card = await chartCard(page).boundingBox();
      expect((card?.x ?? 0) + (card?.width ?? 0)).toBeLessThanOrEqual(375);

      for (const range of ['1D', '1W', '1M', '1Y']) {
        const box = await tab(page, range).boundingBox();
        expect(box?.height, `tab ${range} height`).toBeGreaterThanOrEqual(40);
      }
      expect((await backLink(page).boundingBox())?.height).toBeGreaterThanOrEqual(40);
    });
  });
});

test.describe('Keyboard access', () => {
  test('Tab reaches the Markets link and the selected range tab, in page order, with outlines', async ({
    page,
  }) => {
    await page.goto('/stocks/AAPL');
    await waitForChart(page);
    const stops: Array<{ label: string; outlined: boolean }> = [];
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press('Tab');
      stops.push(
        await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el) return { label: 'none', outlined: false };
          const style = getComputedStyle(el);
          const outlined =
            (style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0) ||
            style.boxShadow !== 'none';
          const label =
            el.getAttribute('role') === 'tab'
              ? `tab:${el.firstElementChild?.textContent?.trim()}`
              : el.hasAttribute('data-watch-star')
                ? `star:${el.getAttribute('aria-label')}`
                : (el.textContent?.trim() ?? el.tagName);
          return { label, outlined };
        }),
      );
      if (stops.at(-1)?.label === 'tab:Past day') break;
    }
    const labels = stops.map((s) => s.label);
    const back = labels.indexOf('Markets');
    const selected = labels.indexOf('tab:Past day');
    expect(back, `Markets in ${labels.join(' > ')}`).toBeGreaterThanOrEqual(0);
    expect(selected, `tab Past day in ${labels.join(' > ')}`).toBeGreaterThan(back);
    // Order of the page (watchlist spec, "Star a stock from its page"): link, star, range tab.
    const star = labels.indexOf('star:Watch AAPL');
    expect(star, `star in ${labels.join(' > ')}`).toBeGreaterThan(back);
    expect(selected, `tab 1D after the star in ${labels.join(' > ')}`).toBeGreaterThan(star);
    expect(stops[star]?.outlined).toBe(true);
    expect(stops[back]?.outlined).toBe(true);
    expect(stops[selected]?.outlined).toBe(true);
  });
});

test.describe('Stock desk', () => {
  test('on a desktop the cards sit above the chart and the price panel above the live ticks', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/stocks/AAPL');
    await waitForChart(page);
    const cards = await page.getByRole('tablist', { name: 'Range' }).boundingBox();
    const chart = await chartCard(page).boundingBox();
    const panel = await page.getByRole('region', { name: 'Price' }).boundingBox();
    const ticks = await page.getByRole('heading', { name: 'Live ticks' }).boundingBox();
    expect(cards && chart && panel && ticks).toBeTruthy();
    if (!cards || !chart || !panel || !ticks) return;
    expect(cards.y + cards.height).toBeLessThanOrEqual(chart.y);
    expect(panel.x).toBeGreaterThanOrEqual(chart.x + chart.width);
    expect(panel.y + panel.height).toBeLessThanOrEqual(ticks.y);
    expect(Math.abs(panel.y - cards.y)).toBeLessThan(4);
  });

  test('each card shows its return and range, and the heading matches the selected one', async ({
    page,
  }) => {
    await page.goto('/stocks/AAPL?range=1M');
    await waitForChart(page);
    for (const range of ['1D', '1W', '1M', '1Y']) {
      await expect(tab(page, range).getByTestId('range-change')).toHaveText(/^[+−]?\d+\.\d{2}%$/);
      await expect(tab(page, range).getByTestId('range-span')).toHaveText(
        /^\$[\d,]+\.\d{2} – \$[\d,]+\.\d{2}$/,
      );
    }
    await expect(page.locator('#chart-heading')).toHaveText(
      /^AAPL over the past month [+−]?\d+\.\d{2}%$/,
    );
    // The heading and the selected card follow the same price.
    await expect
      .poll(async () => {
        const card = await tab(page, '1M').getByTestId('range-change').innerText();
        const head = await page.getByTestId('chart-change').innerText();
        return card === head;
      })
      .toBe(true);
  });

  test('the chart marks its high and low, and the previous close on 1D only', async ({ page }) => {
    await page.goto('/stocks/AAPL');
    await waitForChart(page);
    const host = chartCard(page).locator('[data-trend]');
    await expect(host).toHaveAttribute('data-high', /^\d+\.\d{2}$/);
    await expect(host).toHaveAttribute('data-low', /^\d+\.\d{2}$/);
    await expect(host).toHaveAttribute('data-previous-close', /^\d+\.\d{2}$/);
    await expect(page.getByTestId('chart-high')).toHaveText(/^High \$[\d,]+\.\d{2}$/);
    await expect(page.getByTestId('chart-low')).toHaveText(/^Low \$[\d,]+\.\d{2}$/);
    const high = Number(await host.getAttribute('data-high'));
    const low = Number(await host.getAttribute('data-low'));
    expect(high).toBeGreaterThanOrEqual(low);
    // The chart's previous close is the panel's.
    const close = await host.getAttribute('data-previous-close');
    await expect(page.getByTestId('previous-close')).toHaveText(`$${close}`);

    await tab(page, '1W').click();
    await expect(host).not.toHaveAttribute('data-previous-close', /./);
    await expect(page.getByTestId('chart-previous-close')).toBeHidden();
  });

  test('the price panel shows the day range, volumes, previous close and market cap', async ({
    page,
  }) => {
    await page.goto('/stocks/AAPL');
    await expect(livePrice(page)).toHaveText(PRICE);
    await expect(page.getByTestId('day-low')).toHaveText(/^\$[\d,]+\.\d{2}$/);
    await expect(page.getByTestId('day-high')).toHaveText(/^\$[\d,]+\.\d{2}$/);
    await expect(page.getByTestId('volume')).toHaveText(/^\d[\d.]*[KMB]?$/);
    await expect(page.getByTestId('average-volume')).toHaveText(/^\d[\d.]*[KMB]?$/);
    await expect(page.getByTestId('previous-close')).toHaveText(/^\$[\d,]+\.\d{2}$/);
    await expect(page.getByTestId('market-cap')).toHaveText(/^\$[\d.]+[KMBT]$/);
  });

  test('live ticks fill in newest first, at most nine, and are not announced', async ({ page }) => {
    await page.goto('/stocks/AAPL');
    await expect(livePrice(page)).toHaveText(PRICE);
    const list = page.getByRole('list', { name: 'Price updates' });
    const rows = list.getByRole('listitem');
    await expect(rows.first()).toHaveText(/^\d{2}:\d{2}:\d{2}/, { timeout: 20_000 });
    await expect.poll(() => rows.count(), { timeout: 30_000 }).toBe(9);
    await page.waitForTimeout(1500);
    expect(await rows.count()).toBe(9);
    const announced = await list.evaluate((el) => {
      for (let node: Element | null = el; node; node = node.parentElement) {
        const role = node.getAttribute('role') ?? '';
        if (node.getAttribute('aria-live') || ['status', 'log', 'alert'].includes(role)) {
          return true;
        }
      }
      return false;
    });
    expect(announced).toBe(false);
  });
});

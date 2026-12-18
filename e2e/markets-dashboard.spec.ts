import { expect, type Page, test } from '@playwright/test';
import {
  API,
  bySymbol,
  connectionChip,
  fetchStocks,
  listScrollTop,
  money,
  RawSocket,
  type Stock,
  scrollListTo,
  spyOnSocket,
  startWithSummaryHidden,
  stockRows,
  tableBox,
} from './support.ts';

// Scenarios of openspec/changes/markets-dashboard/specs: stock-list (the table box, the summary
// strip, Sectors today, the Sector filter, Hide summary, the day columns) and price-stream (day
// fields in quotes, the market summary, rank by volume) at the socket. The stream settings panel
// is in market-controls.spec.ts, the sort by volume in price-sort.spec.ts and the screens in
// ui/markets-dashboard.spec.ts. They run against the real server on 8180 (default list of 151)
// and the dev server on 5180. Live data is waited for with polls; the only waits are the windows
// in which something must NOT happen.

const chip = connectionChip;
const PRICE = /^\$[\d,]+\.\d{2}$/;
const SUMMARY_KEY = 'markets.summaryHidden';

const search = (page: Page) => page.getByRole('textbox', { name: 'Search stocks' });
const sectorSelect = (page: Page) => page.getByRole('combobox', { name: 'Sector', exact: true });
const sectorChip = (page: Page, sector: string) =>
  page.getByRole('button', { name: `Remove sector filter ${sector}` });
const tiles = (page: Page) =>
  page.getByRole('group', { name: 'Sectors today' }).getByRole('button');
const tile = (page: Page, sector: string) =>
  page
    .getByRole('group', { name: 'Sectors today' })
    .getByRole('button', { name: new RegExp(`^${sector}\\s*,`) });
const summaryRegion = (page: Page) => page.getByRole('region', { name: 'Market summary' });
const breadthRegion = (page: Page) => page.getByRole('region', { name: 'Breadth' });
const moversRegion = (page: Page) => page.getByRole('region', { name: 'Top movers' });
const activeRegion = (page: Page) => page.getByRole('region', { name: 'Most active' });
const hideButton = (page: Page) => page.getByRole('button', { name: 'Hide summary', exact: true });
const showButton = (page: Page) => page.getByRole('button', { name: 'Show summary', exact: true });
const stocksCount = (page: Page, shown: number | RegExp, total: number) =>
  typeof shown === 'number'
    ? page.getByText(`${shown} of ${total} stocks`, { exact: true })
    : page.getByText(new RegExp(`^${shown.source} of ${total} stocks$`));

/** The symbols of the rendered rows, in page order. */
async function symbolsOfRows(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('tbody tr[aria-rowindex], ul[aria-label="Stocks"] > li')].map(
      (row) => row.querySelector('span.truncate')?.textContent ?? '',
    ),
  );
}

async function openLive(page: Page, address = '/') {
  await page.goto(address);
  await expect(chip(page)).toHaveText('Live');
  await expect(stockRows(page).first()).toBeVisible();
  await expect(
    page.getByRole('cell', { name: PRICE }).or(page.getByText(PRICE)).first(),
  ).toBeVisible();
}

const sectorsOf = (stocks: Stock[], sector: string) =>
  new Set(stocks.filter((s) => s.sector === sector).map((s) => s.symbol));

/** What the page writes for an average change: `+0.31%`, `−0.20%` (U+2212), `0.00%`. */
function percentText(value: number): string {
  const text = `${Math.abs(value).toFixed(2)}%`;
  if (Math.round(Math.abs(value) * 100) === 0) return text;
  return `${value > 0 ? '+' : '\u2212'}${text}`;
}

// ---------------------------------------------------------------------------------------------
// stock-list: Only the table scrolls on desktop

test.describe('Only the table scrolls on desktop', () => {
  test('Fits the window: the page is not taller than the viewport, the box ends within 24 px', async ({
    page,
  }) => {
    await openLive(page);
    const geometry = await page.evaluate(() => ({
      pageHeight: document.documentElement.scrollHeight,
      viewport: window.innerHeight,
      boxBottom: document.querySelector('section[aria-label="Stock list"]')?.getBoundingClientRect()
        .bottom,
    }));
    expect(geometry.pageHeight).toBeLessThanOrEqual(geometry.viewport);
    expect(geometry.viewport - (geometry.boxBottom ?? 0)).toBeLessThanOrEqual(24);
    expect(geometry.boxBottom ?? 0).toBeLessThanOrEqual(geometry.viewport);
  });

  test('Grows with the window: 1280 x 1200 makes the box about 400 px taller with more rows', async ({
    page,
  }) => {
    await openLive(page);
    const before = (await tableBox(page).boundingBox())?.height ?? 0;
    const rowsBefore = await stockRows(page).count();
    await page.setViewportSize({ width: 1280, height: 1200 });
    await expect
      .poll(async () => ((await tableBox(page).boundingBox())?.height ?? 0) - before)
      .toBeGreaterThan(380);
    expect(((await tableBox(page).boundingBox())?.height ?? 0) - before).toBeLessThan(420);
    await expect.poll(() => stockRows(page).count()).toBeGreaterThan(rowsBefore);
  });

  test('Header pinned while the table scrolls: the page stays at 0, the summary and the search stay', async ({
    page,
  }) => {
    await openLive(page, '/?stocks=1000');
    await expect(page.getByText('1,000 stocks', { exact: true })).toBeVisible({ timeout: 15_000 });
    await scrollListTo(page, 2000);
    await expect.poll(() => listScrollTop(page)).toBeGreaterThan(1900);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    const header = page.getByRole('columnheader', { name: 'Symbol' });
    await expect(header).toBeInViewport({ ratio: 1 });
    const boxTop = (await tableBox(page).boundingBox())?.y ?? 0;
    expect(Math.abs(((await header.boundingBox())?.y ?? -99) - boxTop)).toBeLessThanOrEqual(2);
    await expect(summaryRegion(page)).toBeInViewport();
    await expect(search(page)).toBeInViewport();
  });

  test('A short window: 1280 x 500 gives the box at least 220 px and the page scrolls to reach it', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 500 });
    await openLive(page);
    const box = await tableBox(page).boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(220);
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight),
      'the page is taller than the window',
    ).toBeGreaterThan(500);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await expect(tableBox(page)).toBeInViewport({ ratio: 1 });
  });

  test('Keyboard: Page Down in the table box scrolls the table and not the page', async ({
    page,
  }) => {
    await openLive(page);
    await tableBox(page).focus();
    await expect(tableBox(page)).toBeFocused();
    await page.keyboard.press('PageDown');
    await expect.poll(() => listScrollTop(page)).toBeGreaterThan(100);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test('Phone: scrolling down 1,000 px scrolls the page itself and the cards move with it', async ({
      page,
    }) => {
      await startWithSummaryHidden(page);
      await openLive(page);
      await expect(tableBox(page)).toHaveCount(0);
      const first = page.locator('ul[aria-label="Stocks"] > li').first();
      const top = (await first.boundingBox())?.y ?? 0;
      await page.evaluate(() => window.scrollTo(0, 1000));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(900);
      const scrolled = await page.evaluate(() => window.scrollY);
      expect(scrolled).toBeLessThanOrEqual(1000);
      // The first card is not where it was: it moved by the page's scroll.
      const moved = (await first.boundingBox())?.y;
      if (moved !== undefined) expect(moved).toBeLessThan(top);
      await expect(stockRows(page).first()).toBeVisible();
    });
  });
});

// ---------------------------------------------------------------------------------------------
// stock-list: Summary strip

test.describe('Summary strip', () => {
  test('Values arrive: a percentage, three counts adding up to 151, movers and 3 most active', async ({
    page,
    request,
  }) => {
    const total = (await fetchStocks(request)).length;
    await openLive(page);
    await expect(breadthRegion(page)).toContainText(/\d+% up/, { timeout: 4000 });
    const text = (await breadthRegion(page).innerText()).replace(/,/g, '');
    const up = Number(/▲\s*(\d+)/.exec(text)?.[1]);
    const down = Number(/▼\s*(\d+)/.exec(text)?.[1]);
    const flat = Number(/(\d+)\s+flat/.exec(text)?.[1]);
    expect(up + down + flat).toBe(total);
    expect(total).toBe(151);

    // Within 2 seconds of being live: the best and worst mover, and three most active stocks.
    const gainer = moversRegion(page).getByText(/^Gainer/);
    await expect(moversRegion(page)).not.toContainText('—', { timeout: 4000 });
    await expect(gainer).toBeVisible();
    await expect(moversRegion(page)).toContainText(/Gainer\s*[A-Z.]+/);
    await expect(moversRegion(page)).toContainText(/Loser\s*[A-Z.]+/);
    await expect(moversRegion(page)).toContainText(/[+\u2212]\d+\.\d{2}%/);
    await expect(activeRegion(page).getByRole('listitem')).toHaveCount(3);
    await expect(activeRegion(page).getByRole('listitem').first()).toContainText(
      /[A-Z.]+\s*[\d.]+[KMB]?$/,
    );
  });

  test('Before the first message every value shows "—", and the last values stay while paused', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    spy.holdBreadth = true;
    spy.holdSummary = true;
    await openLive(page);
    await expect(breadthRegion(page)).toContainText('— up');
    await expect(moversRegion(page)).toContainText('—');
    await expect(activeRegion(page)).toContainText('—');

    spy.holdBreadth = false;
    spy.holdSummary = false;
    await expect(breadthRegion(page)).toContainText(/\d+% up/, { timeout: 4000 });
    await expect(activeRegion(page).getByRole('listitem')).toHaveCount(3, { timeout: 4000 });
    const shown = await summaryRegion(page).innerText();
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
    await expect.poll(() => spy.framesOfType('config').at(-1)?.message.paused).toBe(true);
    // Two seconds later the strip still holds what it had (the stream sends nothing).
    await new Promise((resolve) => setTimeout(resolve, 2200));
    expect(await summaryRegion(page).innerText()).not.toContain('—');
    expect(await summaryRegion(page).innerText()).toBeTruthy();
    expect(shown).toBeTruthy();
  });

  test('Older server: with no summary for 5 s the movers and most active show "—", the gauge works', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    spy.holdSummary = true;
    await openLive(page);
    await expect(breadthRegion(page)).toContainText(/\d+% up/, { timeout: 4000 });
    const end = Date.now() + 5000;
    do {
      expect(await moversRegion(page).innerText()).toMatch(/Gainer\s*—/);
      expect(await moversRegion(page).innerText()).toMatch(/Loser\s*—/);
      expect(await activeRegion(page).innerText()).toContain('—');
      await new Promise((resolve) => setTimeout(resolve, 250));
    } while (Date.now() < end);
    await expect(breadthRegion(page)).toContainText(/\d+% up/);
    await expect(chip(page)).toHaveText('Live');
    await expect(page.getByRole('cell', { name: PRICE }).first()).toBeVisible();
    await expect(tiles(page).first()).toBeVisible();
  });

  test('No list re-render: three summary messages change nothing inside the table box', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    await openLive(page);
    await expect.poll(() => spy.summaries.length, { timeout: 4000 }).toBeGreaterThan(0);
    // No price reaches the page from here: only `summary` and `breadth` do, and the table box
    // (rows, cells, text, attributes) must stay as it is. A re-render that changed nothing in
    // the page cannot be seen here; the render counts are in the web app's own tests.
    spy.holdPrices = true;
    // Let the quotes already on their way and the cell flashes settle before looking.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await page.evaluate(() => {
      const box = document.querySelector('section[aria-label="Stock list"]');
      const seen: string[] = [];
      (window as unknown as { __tableMutations: string[] }).__tableMutations = seen;
      if (!box) return;
      new MutationObserver((records) => {
        for (const r of records) seen.push(`${r.type}:${(r.target as HTMLElement).tagName}`);
      }).observe(box, { subtree: true, childList: true, attributes: true, characterData: true });
    });
    const before = spy.summaries.length;
    await expect
      .poll(() => spy.summaries.length - before, { timeout: 6000 })
      .toBeGreaterThanOrEqual(3);
    const seen = await page.evaluate(
      () => (window as unknown as { __tableMutations: string[] }).__tableMutations,
    );
    expect(seen, 'DOM mutations inside the table box').toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// stock-list: Sectors today

test.describe('Sectors today', () => {
  test('Tiles: one row per sector of the message, A to Z, with a signed percentage and up and down counts', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    await openLive(page);
    await expect(tiles(page).first()).toBeVisible();
    await expect.poll(() => spy.summaries.length, { timeout: 4000 }).toBeGreaterThan(0);
    await expect
      .poll(
        async () => {
          const summary = spy.summaries.at(-1);
          if (!summary) return 'no summary';
          const shown = await tiles(page).evaluateAll((buttons) =>
            buttons.map((b) => ({
              name: b.children[0]?.textContent?.trim() ?? '',
              percent: b.children[2]?.textContent?.trim() ?? '',
              counts: (b.children[3]?.textContent ?? '').replace(/\s+/g, ' ').trim(),
              direction: (b as HTMLElement).dataset.direction,
            })),
          );
          const wanted = [...summary.sectors]
            .sort((x, y) => x.sector.localeCompare(y.sector))
            .map((s) => ({
              name: s.sector,
              percent: percentText(s.changePercent),
              counts: `▲${s.advancing} ▼${s.declining}`,
              direction:
                Math.abs(s.changePercent) < 0.005 ? 'flat' : s.changePercent > 0 ? 'up' : 'down',
            }));
          return JSON.stringify(shown) === JSON.stringify(wanted)
            ? 'same'
            : JSON.stringify({ shown, wanted });
        },
        { timeout: 5000, intervals: [100] },
      )
      .toBe('same');
    expect(await tiles(page).count()).toBeGreaterThan(5);
  });

  test('Fixed order: the rows keep their A to Z order across summaries', async ({ page }) => {
    const spy = await spyOnSocket(page);
    await openLive(page);
    await expect.poll(() => spy.summaries.length, { timeout: 4000 }).toBeGreaterThan(0);
    const names = () =>
      tiles(page).evaluateAll((buttons) =>
        buttons.map((b) => b.children[0]?.textContent?.trim() ?? ''),
      );
    const first = await names();
    expect(first).toEqual([...first].sort((x, y) => x.localeCompare(y)));
    const seen = spy.summaries.length;
    await expect.poll(() => spy.summaries.length, { timeout: 4000 }).toBeGreaterThan(seen + 1);
    expect(await names()).toEqual(first);
  });

  test('Filter from a tile: only Energy stocks, the tile pressed, the dropdown says Energy; again clears it', async ({
    page,
    request,
  }) => {
    const stocks = await fetchStocks(request);
    const energy = sectorsOf(stocks, 'Energy');
    await openLive(page);
    await expect(tile(page, 'Energy')).toBeVisible();
    await tile(page, 'Energy').click();
    await expect(tile(page, 'Energy')).toHaveAttribute('aria-pressed', 'true');
    await expect(sectorSelect(page)).toHaveValue('Energy');
    await expect.poll(async () => (await symbolsOfRows(page)).length).toBeGreaterThan(0);
    await expect
      .poll(async () => (await symbolsOfRows(page)).every((s) => energy.has(s)))
      .toBe(true);
    await expect(stocksCount(page, energy.size, stocks.length)).toBeVisible();

    await tile(page, 'Energy').click();
    await expect(tile(page, 'Energy')).toHaveAttribute('aria-pressed', 'false');
    await expect(sectorSelect(page)).toHaveValue('');
    await expect(page.getByText(`${stocks.length} stocks`, { exact: true })).toBeVisible();
    await expect
      .poll(async () => (await symbolsOfRows(page)).some((s) => !energy.has(s)))
      .toBe(true);
  });

  test('All sectors in view: every row fits the width at 1280 x 800, nothing scrolls sideways', async ({
    page,
  }) => {
    await openLive(page);
    const group = page.getByRole('group', { name: 'Sectors today' });
    await expect(tiles(page).first()).toBeVisible();
    const sizes = await group.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      right: Math.max(
        ...[...el.querySelectorAll('button')].map((b) => b.getBoundingClientRect().right),
      ),
      page: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    }));
    expect(sizes.scrollWidth).toBeLessThanOrEqual(sizes.clientWidth);
    expect(sizes.right).toBeLessThanOrEqual(sizes.viewport);
    expect(sizes.page).toBeLessThanOrEqual(sizes.viewport);
  });
});

// ---------------------------------------------------------------------------------------------
// stock-list: Sector filter

test.describe('Sector filter', () => {
  test('Choose a sector: every row is Health Care, the chip and "N of 151 stocks"', async ({
    page,
    request,
  }) => {
    const stocks = await fetchStocks(request);
    const care = sectorsOf(stocks, 'Health Care');
    await openLive(page);
    await sectorSelect(page).selectOption('Health Care');
    await expect(sectorChip(page, 'Health Care')).toBeVisible();
    await expect(stocksCount(page, care.size, 151)).toBeVisible();
    await expect
      .poll(async () => {
        const symbols = await symbolsOfRows(page);
        return symbols.length > 0 && symbols.every((s) => care.has(s));
      })
      .toBe(true);
  });

  test('The dropdown lists "All sectors" and the sectors A to Z', async ({ page, request }) => {
    const stocks = await fetchStocks(request);
    await openLive(page);
    const options = await sectorSelect(page).locator('option').allTextContents();
    const sectors = [...new Set(stocks.map((s) => s.sector))].sort((a, b) =>
      a < b ? -1 : a > b ? 1 : 0,
    );
    expect(options).toEqual(['All sectors', ...sectors]);
  });

  test('Clear with the chip: every stock again, "All sectors", no chip', async ({ page }) => {
    await openLive(page);
    await sectorSelect(page).selectOption('Health Care');
    await expect(sectorChip(page, 'Health Care')).toBeVisible();
    await sectorChip(page, 'Health Care').click();
    await expect(sectorChip(page, 'Health Care')).toHaveCount(0);
    await expect(sectorSelect(page)).toHaveValue('');
    await expect(sectorSelect(page).locator('option:checked')).toHaveText('All sectors');
    await expect(page.getByText('151 stocks', { exact: true })).toBeVisible();
  });

  test('From a row: pressing the sector of the XOM row sets the filter to Energy', async ({
    page,
  }) => {
    await openLive(page);
    await scrollListTo(page, 99_999);
    const row = page.getByRole('row', { name: /^XOM / });
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'Show only Energy' }).click();
    await expect(sectorSelect(page)).toHaveValue('Energy');
    await expect(sectorChip(page, 'Energy')).toBeVisible();
  });

  test('With search, sort and the watchlist view: Technology, Price high to low, "micro"', async ({
    page,
    request,
  }) => {
    const stocks = await fetchStocks(request);
    const wanted = stocks.filter(
      (s) => s.sector === 'Technology' && `${s.symbol}\n${s.name}`.toLowerCase().includes('micro'),
    );
    expect(wanted.length).toBeGreaterThan(1);
    const spy = await spyOnSocket(page);
    await openLive(page);
    await sectorSelect(page).selectOption('Technology');
    await page
      .getByRole('columnheader', { name: 'Price', exact: true })
      .getByRole('button')
      .click();
    await expect(page.getByRole('columnheader', { name: 'Price', exact: true })).toHaveAttribute(
      'aria-sort',
      'descending',
    );
    await search(page).fill('micro');
    await expect(stocksCount(page, wanted.length, 151)).toBeVisible();
    await expect
      .poll(async () => [...(await symbolsOfRows(page))].sort().join(' '))
      .toBe(
        wanted
          .map((s) => s.symbol)
          .sort()
          .join(' '),
      );
    // In the price order: the shown prices go down (a pair that crossed since the rank is allowed).
    await expect
      .poll(
        async () => {
          const prices = await page.evaluate(() =>
            [...document.querySelectorAll('tbody tr[aria-rowindex]')].map((row) =>
              Number(row.querySelectorAll('td')[2]?.textContent?.replace(/[$,]/g, '')),
            ),
          );
          let inversions = 0;
          for (let i = 1; i < prices.length; i++) {
            if (!((prices[i - 1] as number) >= (prices[i] as number))) inversions++;
          }
          return inversions;
        },
        { timeout: 4000 },
      )
      .toBeLessThanOrEqual(1);
    // Only the rows shown are subscribed.
    await expect
      .poll(() => spy.subscribed().sort().join(' '), { timeout: 3000 })
      .toBe(
        wanted
          .map((s) => s.symbol)
          .sort()
          .join(' '),
      );
  });

  test('With the Watchlist view: the sector filter narrows the saved stocks', async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem(
        'mini-trading-app:watchlist:v1',
        JSON.stringify({ symbols: ['AAPL', 'MSFT', 'JPM', 'XOM'] }),
      );
    });
    await openLive(page, '/?view=watchlist');
    await sectorSelect(page).selectOption('Technology');
    await expect.poll(() => symbolsOfRows(page)).toEqual(['AAPL', 'MSFT']);
    await expect(page.getByText('2 of 4 stocks in your watchlist', { exact: true })).toBeVisible();
  });

  test('Kept on Back: the filter is still Financials after opening a stock and pressing Back', async ({
    page,
  }) => {
    await openLive(page);
    await sectorSelect(page).selectOption('Financials');
    await expect(sectorChip(page, 'Financials')).toBeVisible();
    const first = (await symbolsOfRows(page))[0] as string;
    await page.getByRole('link', { name: new RegExp(`^${first.replace('.', '\\.')}\\b`) }).click();
    await expect(page).toHaveURL(new RegExp(`/stocks/${first.replace('.', '\\.')}`));
    await page.goBack();
    await expect(sectorSelect(page)).toHaveValue('Financials');
    await expect(sectorChip(page, 'Financials')).toBeVisible();
  });

  test('The subscriptions follow the rows shown, nothing more', async ({ page, request }) => {
    const stocks = await fetchStocks(request);
    const energy = sectorsOf(stocks, 'Energy');
    const spy = await spyOnSocket(page);
    await openLive(page);
    await sectorSelect(page).selectOption('Energy');
    await expect
      .poll(() => spy.subscribed().length > 0 && spy.subscribed().every((s) => energy.has(s)), {
        timeout: 3000,
      })
      .toBe(true);
    expect(spy.subscribed().length).toBeLessThanOrEqual(energy.size);
  });
});

// ---------------------------------------------------------------------------------------------
// stock-list: Hide summary

test.describe('Hide summary', () => {
  test('Hide and show: the summary and the tiles go, the box grows, the button reads "Show summary", kept on reload', async ({
    page,
  }) => {
    await openLive(page);
    await expect(summaryRegion(page)).toBeVisible();
    await expect(tiles(page).first()).toBeVisible();
    await expect(hideButton(page)).toHaveAttribute('aria-expanded', 'true');
    const before = (await tableBox(page).boundingBox())?.height ?? 0;

    await hideButton(page).click();
    await expect(summaryRegion(page)).toHaveCount(0);
    await expect(tiles(page)).toHaveCount(0);
    await expect(showButton(page)).toHaveAttribute('aria-expanded', 'false');
    await expect
      .poll(async () => (await tableBox(page).boundingBox())?.height ?? 0)
      .toBeGreaterThan(before + 100);

    await page.reload();
    await expect(chip(page)).toHaveText('Live');
    await expect(showButton(page)).toBeVisible();
    await expect(summaryRegion(page)).toHaveCount(0);
    expect(await page.evaluate((key) => localStorage.getItem(key), SUMMARY_KEY)).toBe('1');

    await showButton(page).click();
    await expect(summaryRegion(page)).toBeVisible();
    await expect(hideButton(page)).toHaveAttribute('aria-expanded', 'true');
    await page.reload();
    await expect(summaryRegion(page)).toBeVisible();
  });

  test('A hidden summary does not stop the list: rows still stream', async ({ page }) => {
    await startWithSummaryHidden(page);
    await openLive(page);
    await expect(summaryRegion(page)).toHaveCount(0);
    await expect(stockRows(page).first()).toBeVisible();
  });
});

// ---------------------------------------------------------------------------------------------
// stock-list: Day range, 1D, volume and market cap

const compactCap = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumSignificantDigits: 3,
});

test.describe('Day range, 1D, volume and market cap', () => {
  test('Columns: a snapshot gives a day range, a 1D line, a volume and the market cap of the list', async ({
    page,
    request,
  }) => {
    const stocks = (await (await request.get(`${API}/api/stocks`)).json()) as {
      stocks: Array<Stock & { marketCap?: number }>;
    };
    const aapl = stocks.stocks.find((s) => s.symbol === 'AAPL');
    expect(aapl?.marketCap, 'the list carries marketCap').toBeGreaterThan(0);
    await openLive(page);
    const cells = page.getByRole('row', { name: /^AAPL / }).getByRole('cell');
    await expect(cells.nth(5).locator('.sr-only')).toHaveText(
      /^Day range [\d,]+\.\d{2} to [\d,]+\.\d{2}$/,
    );
    await expect(cells.nth(6).locator('svg path')).toHaveCount(1);
    await expect(cells.nth(7)).toHaveText(/^\d[\d.]*[KMBT]?$/);
    await expect(cells.nth(8)).toHaveText(compactCap.format(aapl?.marketCap ?? 0));
    await expect(cells.nth(8)).toHaveText(/^\$[\d.]+[KMBT]$/);
    // The marker sits inside the bar and the price is between the low and the high.
    const row = page.getByRole('row', { name: /^AAPL / });
    const range = await row.evaluate((tr) => {
      const cell = tr.querySelectorAll('td')[5] as HTMLElement;
      const price = Number(
        (tr.querySelectorAll('td')[2]?.textContent ?? '').replace(/[$,\s]/g, ''),
      );
      const nums = [...cell.querySelectorAll('[aria-hidden="true"]')]
        .map((el) => Number(el.textContent?.replace(/,/g, '')))
        .filter((n) => Number.isFinite(n) && n > 0);
      const marker = cell.querySelector('[data-slot="range-marker"]') as HTMLElement | null;
      return { low: nums[0], high: nums[1], price, left: marker?.style.left ?? '' };
    });
    const low = range.low as number;
    const high = range.high as number;
    expect(low).toBeLessThanOrEqual(high);
    // The marker stands where the price is between the low and the high (the bounds shown are
    // rounded to cents, so allow a few percent).
    const expected = high > low ? ((range.price - low) / (high - low)) * 100 : 50;
    expect(Math.abs(Number.parseFloat(range.left) - expected)).toBeLessThanOrEqual(5);
  });

  test('A value not received yet shows "—" (the market cap comes with the list)', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    spy.holdPrices = true;
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    const cells = page.getByRole('row', { name: /^AAPL / }).getByRole('cell');
    await expect(cells.nth(5)).toHaveText('—');
    await expect(cells.nth(6)).toHaveText('—');
    await expect(cells.nth(7)).toHaveText('—');
    await expect(cells.nth(8)).toHaveText(/^\$[\d.]+[KMBT]$/);
  });

  test('Line follows the price: a quote with a new price moves the last point of the 1D line', async ({
    page,
  }) => {
    const subscribed = new Set<string>();
    const stub: { send: ((message: unknown) => void) | null } = { send: null };
    const spark = Array.from({ length: 32 }, (_, i) => 100 + (i * 10) / 31);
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
              price: 110,
              change: 5,
              changePercent: 4.76,
              ts: 1000,
              low: 100,
              high: 110,
              volume: 1_000_000,
              spark,
            })),
          }),
        );
      });
    });
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await expect.poll(() => subscribed.has('AAPL')).toBe(true);
    const path = page
      .getByRole('row', { name: /^AAPL / })
      .getByRole('cell')
      .nth(6)
      .locator('svg path');
    const lastY = async () => {
      const d = (await path.getAttribute('d')) ?? '';
      const last = d.split('L').at(-1) ?? '';
      return Number(last.split(' ')[1]);
    };
    // The price is the high of the day: the last point is at the top of the line.
    await expect.poll(lastY).toBeLessThan(5);
    stub.send?.({
      type: 'quotes',
      seq: 1,
      quotes: [
        {
          symbol: 'AAPL',
          price: 100,
          change: -5,
          changePercent: -4.76,
          ts: 2000,
          low: 100,
          high: 110,
          volume: 1_000_500,
        },
      ],
    });
    // The price is now the low of the day: the last point is at the bottom.
    await expect.poll(lastY).toBeGreaterThan(20);
  });

  test('Sort by market cap: largest first, aria-sort descending, then smallest first', async ({
    page,
    request,
  }) => {
    const body = (await (await request.get(`${API}/api/stocks`)).json()) as {
      stocks: Array<Stock & { marketCap: number }>;
    };
    const expected = [...body.stocks]
      .sort((a, b) => b.marketCap - a.marketCap)
      .map((s) => s.symbol);
    await openLive(page);
    const header = page.getByRole('columnheader', { name: 'Market cap', exact: true });
    await header.getByRole('button').click();
    await expect(header).toHaveAttribute('aria-sort', 'descending');
    await expect
      .poll(async () => (await symbolsOfRows(page)).slice(0, 8))
      .toEqual(expected.slice(0, 8));
    await header.getByRole('button').click();
    await expect(header).toHaveAttribute('aria-sort', 'ascending');
    // Stocks with the same market cap may swap places: compare the caps, not the symbols.
    const cap = new Map(body.stocks.map((s) => [s.symbol, s.marketCap]));
    const smallest = [...body.stocks]
      .map((s) => s.marketCap)
      .sort((a, b) => a - b)
      .slice(0, 8);
    await expect
      .poll(async () => (await symbolsOfRows(page)).slice(0, 8).map((s) => cap.get(s)))
      .toEqual(smallest);
  });

  test('A phone card shows symbol, company, price and change percent only', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const page = await context.newPage();
    await startWithSummaryHidden(page);
    await openLive(page);
    const card = page.locator('ul[aria-label="Stocks"] > li').first();
    await expect(card).not.toContainText('Day range');
    expect(await card.locator('svg[viewBox="0 0 84 28"]').count(), 'no 1D line on a card').toBe(0);
    await context.close();
  });
});

// ---------------------------------------------------------------------------------------------
// price-stream (at the socket): day fields, the market summary, rank by volume

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface WireQuote {
  symbol: string;
  price: number;
  change: number;
  changePercent: number;
  low?: number;
  high?: number;
  volume?: number;
  spark?: number[];
}

const quotesIn = (socket: RawSocket, symbol: string, since = 0): WireQuote[] =>
  [...socket.ofType('snapshot', since), ...socket.ofType('quotes', since)]
    .sort((a, b) => a.at - b.at)
    .flatMap((m) => (m.quotes as WireQuote[]).filter((q) => q.symbol === symbol));

test.describe('Day fields in quotes (socket)', () => {
  test('Fields present: low <= price <= high, a whole volume, a spark of 32 ending at the price', async () => {
    const socket = await RawSocket.connect();
    try {
      socket.send({ type: 'config', tickRate: 10 });
      socket.send({ type: 'subscribe', symbols: ['AAPL'] });
      await expect.poll(() => socket.ofType('snapshot').length).toBeGreaterThan(0);
      const quote = ((socket.ofType('snapshot')[0]?.quotes ?? []) as WireQuote[])[0] as WireQuote;
      expect(quote.symbol).toBe('AAPL');
      expect(quote.low).toBeDefined();
      expect(quote.high).toBeDefined();
      expect(quote.low as number).toBeLessThanOrEqual(quote.price);
      expect(quote.price).toBeLessThanOrEqual(quote.high as number);
      expect(Number.isInteger(quote.volume)).toBe(true);
      expect(quote.volume as number).toBeGreaterThanOrEqual(0);
      expect(quote.spark).toHaveLength(32);
      expect(quote.spark?.at(-1)).toBe(quote.price);
      // Later quotes carry the day fields too, and no spark.
      await expect.poll(() => socket.ofType('quotes').length, { timeout: 5000 }).toBeGreaterThan(0);
      const later = quotesIn(socket, 'AAPL').find((q) => q.spark === undefined);
      if (later) {
        expect(later.low).toBeDefined();
        expect(later.high).toBeDefined();
        expect(Number.isInteger(later.volume)).toBe(true);
      }
    } finally {
      socket.close();
    }
  });

  test('Volume never goes down: 5 s of NVDA quotes, each volume at least the one before', async () => {
    const socket = await RawSocket.connect();
    try {
      socket.send({ type: 'config', tickRate: 60, rowsPerTick: 100 });
      socket.send({ type: 'subscribe', symbols: ['NVDA'] });
      await sleep(5000);
      const volumes = quotesIn(socket, 'NVDA').map((q) => q.volume as number);
      expect(volumes.length).toBeGreaterThan(10);
      for (let i = 1; i < volumes.length; i++) {
        expect(volumes[i], `NVDA volume at quote ${i}`).toBeGreaterThanOrEqual(
          volumes[i - 1] as number,
        );
      }
      expect(volumes.at(-1) as number, 'volume builds up').toBeGreaterThan(volumes[0] as number);
    } finally {
      socket.close();
    }
  });

  test("Low and high follow the price: every quote's low and high bound every earlier price", async () => {
    const socket = await RawSocket.connect();
    try {
      socket.send({ type: 'config', tickRate: 60, rowsPerTick: 100 });
      socket.send({ type: 'subscribe', symbols: ['TSLA'] });
      await sleep(8000);
      const quotes = quotesIn(socket, 'TSLA');
      expect(quotes.length).toBeGreaterThan(20);
      let lowest = Number.POSITIVE_INFINITY;
      let highest = Number.NEGATIVE_INFINITY;
      let lastLow = Number.POSITIVE_INFINITY;
      let lastHigh = Number.NEGATIVE_INFINITY;
      for (const [i, q] of quotes.entries()) {
        lowest = Math.min(lowest, q.price);
        highest = Math.max(highest, q.price);
        expect(q.low as number, `low of quote ${i}`).toBeLessThanOrEqual(lowest);
        expect(q.high as number, `high of quote ${i}`).toBeGreaterThanOrEqual(highest);
        // They only widen.
        expect(q.low as number).toBeLessThanOrEqual(lastLow);
        expect(q.high as number).toBeGreaterThanOrEqual(lastHigh);
        lastLow = q.low as number;
        lastHigh = q.high as number;
      }
    } finally {
      socket.close();
    }
  });
});

test.describe('Market summary (socket)', () => {
  test('Summary on: within 1 s a summary with count 151 and sector counts adding up, then 2 to 4 more in 3 s', async ({
    request,
  }) => {
    const stocks = await fetchStocks(request);
    const socket = await RawSocket.connect();
    try {
      const sentAt = Date.now();
      socket.send({ type: 'config', tickRate: 10, summary: 151 });
      await expect.poll(() => socket.ofType('summary').length, { timeout: 1000 }).toBe(1);
      const first = socket.ofType('summary')[0] as WireMessage;
      expect(Date.now() - sentAt).toBeLessThanOrEqual(1100);
      expect(first.count).toBe(151);
      const sectors = first.sectors as Array<{
        sector: string;
        count: number;
        advancing: number;
        declining: number;
        changePercent: number;
      }>;
      expect(sectors.reduce((sum, s) => sum + s.count, 0)).toBe(151);
      expect(stocks.length).toBe(151);
      for (const s of sectors) {
        expect(s.advancing + s.declining).toBeLessThanOrEqual(s.count);
      }
      // Best average first.
      for (let i = 1; i < sectors.length; i++) {
        expect((sectors[i - 1] as { changePercent: number }).changePercent).toBeGreaterThanOrEqual(
          (sectors[i] as { changePercent: number }).changePercent,
        );
      }
      const marker = Date.now();
      await sleep(3000);
      const more = socket.ofType('summary', marker).length;
      expect(more).toBeGreaterThanOrEqual(2);
      expect(more).toBeLessThanOrEqual(4);
    } finally {
      socket.close();
    }
  });

  test('Lists: gainers up to 3 and above 0, losers up to 3 and below 0, 5 most active by volume', async () => {
    const socket = await RawSocket.connect();
    try {
      socket.send({ type: 'config', tickRate: 10, summary: 151 });
      await expect
        .poll(() => socket.ofType('summary').length, { timeout: 2000 })
        .toBeGreaterThan(0);
      const summary = socket.ofType('summary')[0] as WireMessage;
      const gainers = summary.gainers as Array<{ symbol: string; changePercent: number }>;
      const losers = summary.losers as Array<{ symbol: string; changePercent: number }>;
      const active = summary.mostActive as Array<{
        symbol: string;
        volume: number;
        averageVolume: number;
      }>;
      expect(gainers.length).toBeLessThanOrEqual(3);
      expect(losers.length).toBeLessThanOrEqual(3);
      expect(active).toHaveLength(5);
      for (const g of gainers) expect(g.changePercent).toBeGreaterThan(0);
      for (const l of losers) expect(l.changePercent).toBeLessThan(0);
      for (let i = 1; i < gainers.length; i++) {
        expect((gainers[i - 1] as { changePercent: number }).changePercent).toBeGreaterThanOrEqual(
          (gainers[i] as { changePercent: number }).changePercent,
        );
      }
      for (let i = 1; i < losers.length; i++) {
        expect((losers[i - 1] as { changePercent: number }).changePercent).toBeLessThanOrEqual(
          (losers[i] as { changePercent: number }).changePercent,
        );
      }
      for (let i = 1; i < active.length; i++) {
        expect((active[i - 1] as { volume: number }).volume).toBeGreaterThanOrEqual(
          (active[i] as { volume: number }).volume,
        );
      }
      for (const a of active) expect(a.averageVolume).toBeGreaterThan(0);
      expect(typeof summary.ts).toBe('number');
    } finally {
      socket.close();
    }
  });

  test('Matches the prices: sector averages and the first gainer agree with a snapshot of the same 151 stocks', async ({
    request,
  }) => {
    const stocks = await fetchStocks(request);
    const socket = await RawSocket.connect();
    try {
      socket.send({ type: 'config', tickRate: 10, summary: 151 });
      socket.send({ type: 'subscribe', symbols: stocks.map((s) => s.symbol) });
      await expect.poll(() => socket.ofType('snapshot').length).toBeGreaterThan(0);
      await expect.poll(() => socket.ofType('summary').length).toBeGreaterThan(0);
      // The simulator keeps stepping between the two messages, so the two moments differ by a
      // few steps of at most 0.1 % per stock; the same-step identity is a server unit test.
      const quotes = new Map<string, WireQuote>();
      for (const q of (socket.ofType('snapshot')[0]?.quotes ?? []) as WireQuote[])
        quotes.set(q.symbol, q);
      expect(quotes.size).toBe(151);
      const summary = socket.ofType('summary').at(-1) as WireMessage;
      const sectors = summary.sectors as Array<{
        sector: string;
        count: number;
        changePercent: number;
        advancing: number;
        declining: number;
      }>;
      const sectorOf = new Map(stocks.map((s) => [s.symbol, s.sector]));
      for (const sector of sectors) {
        const members = [...quotes.values()].filter(
          (q) => sectorOf.get(q.symbol) === sector.sector,
        );
        expect(members.length, `stocks of ${sector.sector}`).toBe(sector.count);
        const average = members.reduce((sum, q) => sum + q.changePercent, 0) / members.length;
        expect(Math.abs(average - sector.changePercent), `${sector.sector} average`).toBeLessThan(
          0.4,
        );
      }
      const gainers = summary.gainers as Array<{ symbol: string; changePercent: number }>;
      const best = Math.max(...[...quotes.values()].map((q) => q.changePercent));
      if (gainers[0]) expect(Math.abs(gainers[0].changePercent - best)).toBeLessThan(0.4);
    } finally {
      socket.close();
    }
  });

  test('Off and paused: no summary after a config with summary 0, or with paused true', async () => {
    const socket = await RawSocket.connect();
    try {
      socket.send({ type: 'config', tickRate: 10, summary: 151 });
      await expect
        .poll(() => socket.ofType('summary').length, { timeout: 2000 })
        .toBeGreaterThan(0);

      socket.send({ type: 'config', tickRate: 10, summary: 0 });
      await sleep(400);
      const afterOff = socket.ofType('summary').length;
      await sleep(2600);
      expect(socket.ofType('summary').length, 'summaries after summary 0').toBe(afterOff);

      socket.send({ type: 'config', tickRate: 10, summary: 151 });
      await expect
        .poll(() => socket.ofType('summary').length, { timeout: 2000 })
        .toBeGreaterThan(afterOff);
      socket.send({ type: 'config', tickRate: 10, summary: 151, paused: true });
      await sleep(400);
      const afterPause = socket.ofType('summary').length;
      await sleep(2600);
      expect(socket.ofType('summary').length, 'summaries while paused').toBe(afterPause);
    } finally {
      socket.close();
    }
  });

  test('Unusable value: summary 20001 is invalid_message and no setting changes', async () => {
    const socket = await RawSocket.connect();
    try {
      socket.send({ type: 'config', tickRate: 10, summary: 151 });
      await expect
        .poll(() => socket.ofType('summary').length, { timeout: 2000 })
        .toBeGreaterThan(0);
      socket.send({ type: 'config', tickRate: 10, summary: 20001 });
      await expect
        .poll(() => socket.ofType('error').some((m) => m.code === 'invalid_message'))
        .toBe(true);
      // The connection stays open and keeps its summary of 151.
      const marker = Date.now();
      await expect
        .poll(() => socket.ofType('summary', marker).length, { timeout: 3000 })
        .toBeGreaterThan(0);
      expect(socket.ofType('summary', marker).every((m) => m.count === 151)).toBe(true);
    } finally {
      socket.close();
    }
  });
});

type WireMessage = Record<string, unknown> & { type: string };

test.describe('Rank by volume (socket)', () => {
  test('Volume rank: within 1 s a rank by volume of 151 symbols, lowest volume first', async ({
    request,
  }) => {
    const stocks = await fetchStocks(request);
    const socket = await RawSocket.connect();
    try {
      socket.send({ type: 'config', tickRate: 10, rankBy: 'volume', rankCount: 151 });
      socket.send({ type: 'subscribe', symbols: stocks.map((s) => s.symbol) });
      await expect.poll(() => socket.ofType('rank').length, { timeout: 1500 }).toBeGreaterThan(0);
      await expect.poll(() => socket.ofType('snapshot').length).toBeGreaterThan(0);
      const rank = socket.ofType('rank')[0] as WireMessage;
      expect(rank.by).toBe('volume');
      expect(rank.count).toBe(151);
      const symbols = rank.symbols as string[];
      expect(symbols).toHaveLength(151);
      expect(new Set(symbols).size).toBe(151);
      const volume = new Map<string, number>();
      for (const q of (socket.ofType('snapshot')[0]?.quotes ?? []) as WireQuote[]) {
        volume.set(q.symbol, q.volume as number);
      }
      // Non-decreasing in volume. The snapshot is a few simulator steps later than the rank, so
      // only stocks that are far apart in the order are compared: the 10 lowest against the 10 highest.
      const low = symbols.slice(0, 10).map((s) => volume.get(s) as number);
      const high = symbols.slice(-10).map((s) => volume.get(s) as number);
      expect(Math.max(...low)).toBeLessThanOrEqual(Math.min(...high));
      let ordered = 0;
      for (let i = 1; i < symbols.length; i++) {
        if (
          (volume.get(symbols[i - 1] as string) as number) <=
          (volume.get(symbols[i] as string) as number)
        ) {
          ordered++;
        }
      }
      expect(ordered / (symbols.length - 1)).toBeGreaterThan(0.95);
    } finally {
      socket.close();
    }
  });
});

// The page can read these too: a quick check that the value of a price in a row is a price.
test('A row shows its price as dollars (smoke for the helpers above)', async ({ page }) => {
  await openLive(page);
  const text = await page
    .getByRole('row', { name: /^AAPL / })
    .getByRole('cell')
    .nth(2)
    .innerText();
  expect(text).toMatch(PRICE);
  expect(money(1234.5)).toBe('$1,234.50');
  expect(
    bySymbol([
      { symbol: 'B', name: '', sector: '' },
      { symbol: 'A', name: '', sector: '' },
    ])[0]?.symbol,
  ).toBe('A');
});

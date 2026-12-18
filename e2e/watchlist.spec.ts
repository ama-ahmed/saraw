import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  announcer,
  bySymbol,
  connectionChip,
  fetchStocks,
  STOCKS_URL,
  spyOnSocket,
} from './support.ts';

// Browser scenarios of openspec/changes/watchlist/specs (watchlist, navigation). Each test names
// the requirement it covers. Everything runs against the real server on 8180 (default universe,
// 151 stocks) and the dev server on 5180. Storage is seeded with `addInitScript` before the
// app loads; the seed is written once per tab (a flag in `sessionStorage`), so a reload shows
// what the app itself saved. Live data is waited for with polls, never with fixed sleeps.

const KEY = 'mini-trading-app:watchlist:v1';
const KEY_V0 = 'mini-trading-app:watchlist:v0';
const PRICE = /^\$[\d,]+\.\d{2}$/;

const rows = (page: Page) => page.locator('tbody tr[aria-rowindex], ul[aria-label="Stocks"] > li');
const search = (page: Page) => page.getByRole('textbox', { name: 'Search stocks' });
const star = (page: Page, symbol: string) => page.getByRole('button', { name: `Watch ${symbol}` });
const allTab = (page: Page) => page.getByRole('tab', { name: 'All', exact: true });
const watchTab = (page: Page) => page.getByRole('tab', { name: /^Watchlist/ });
const pressedStars = (page: Page) => page.locator('button[data-watch-star][aria-pressed="true"]');
const rowLink = (page: Page, symbol: string) =>
  page.getByRole('link', { name: new RegExp(`^${symbol.replace('.', '\\.')}\\b`) });
const showAll = (page: Page) => page.getByRole('button', { name: 'Show all stocks' });
const storageNote = (page: Page) => page.getByText(/Your watchlist can.t be saved in this browser/);
const headline = (page: Page, text: string | RegExp) => page.getByText(text, { exact: true });

/** The path and query the address bar shows. */
const where = (page: Page) => {
  const url = new URL(page.url());
  return `${url.pathname}${url.search}`;
};

/** The symbols of the rendered rows, in page order. */
async function symbolsOfRows(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('tbody tr[aria-rowindex], ul[aria-label="Stocks"] > li')].map(
      (row) => row.querySelector('span.truncate')?.textContent ?? '',
    ),
  );
}

/** Writes `value` under `key` before the app starts, once per tab. */
async function seed(page: Page, entries: Record<string, string>) {
  await page.addInitScript((items) => {
    if (sessionStorage.getItem('test-seeded')) return;
    sessionStorage.setItem('test-seeded', '1');
    for (const [key, value] of Object.entries(items)) localStorage.setItem(key, value);
  }, entries);
}

const seedSymbols = (page: Page, symbols: string[]) =>
  seed(page, { [KEY]: JSON.stringify({ symbols }) });

async function stored(page: Page, key = KEY): Promise<string | null> {
  return page.evaluate((k) => localStorage.getItem(k), key);
}

async function openMarkets(page: Page, path = '/') {
  await page.goto(path);
  await expect(rows(page).first().or(page.getByText('Your watchlist is empty'))).toBeVisible();
  await expect(connectionChip(page)).toHaveText('Live');
}

/** Searches for one symbol, so its row is rendered whatever the list's length. */
async function show(page: Page, symbol: string) {
  await search(page).fill(symbol);
  await expect(star(page, symbol)).toBeVisible();
}

async function expectCount(page: Page, n: number) {
  await expect(watchTab(page)).toHaveText(new RegExp(`^Watchlist\\s*${n}$`));
}

async function expectFirstPrices(page: Page) {
  await expect(page.getByText(PRICE).first()).toBeVisible();
}

/** How far up and down a control answers a tap, probed from its center. */
async function reach(locator: Locator): Promise<number> {
  await locator.scrollIntoViewIfNeeded();
  return locator.evaluate((el) => {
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
}

// --- Star a stock from the list ------------------------------------------------------------

test.describe('Star a stock from the list', () => {
  test('Add from a row: pressed, the count shows 1, the address is still /', async ({ page }) => {
    await openMarkets(page);
    await show(page, 'AAPL');
    await expect(star(page, 'AAPL')).toHaveAttribute('aria-pressed', 'false');
    await star(page, 'AAPL').click();
    await expect(star(page, 'AAPL')).toHaveAttribute('aria-pressed', 'true');
    await expectCount(page, 1);
    expect(where(page)).toBe('/');
  });

  test('Remove from a row: not pressed, the count shows 0', async ({ page }) => {
    await seedSymbols(page, ['AAPL']);
    await openMarkets(page);
    await show(page, 'AAPL');
    await expect(star(page, 'AAPL')).toHaveAttribute('aria-pressed', 'true');
    await expectCount(page, 1);
    await star(page, 'AAPL').click();
    await expect(star(page, 'AAPL')).toHaveAttribute('aria-pressed', 'false');
    await expectCount(page, 0);
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

    test('From a phone card: the star of MSFT is pressed and its page is not opened', async ({
      page,
    }) => {
      await openMarkets(page);
      await show(page, 'MSFT');
      await star(page, 'MSFT').tap();
      await expect(star(page, 'MSFT')).toHaveAttribute('aria-pressed', 'true');
      await expectCount(page, 1);
      expect(where(page)).toBe('/');
      await expect(page.getByRole('heading', { level: 1, name: /Microsoft/ })).toHaveCount(0);
    });
  });

  test('The star is not part of the link: a click leaves Markets at / and the row link holds no star', async ({
    page,
  }) => {
    await openMarkets(page);
    await show(page, 'MSFT');
    await star(page, 'MSFT').click();
    await expect(star(page, 'MSFT')).toHaveAttribute('aria-pressed', 'true');
    expect(where(page)).toBe('/');
    await expect(rowLink(page, 'MSFT')).toHaveCount(1);
    await expect(rowLink(page, 'MSFT').getByRole('button')).toHaveCount(0);
    await expect(rowLink(page, 'MSFT').locator('[data-watch-star]')).toHaveCount(0);
  });
});

// --- Star a stock from its page ------------------------------------------------------------

test.describe('Star a stock from its page', () => {
  test('Add from the page, then Back in Markets: the row star is pressed and the count is 1', async ({
    page,
  }) => {
    await page.goto('/stocks/AAPL');
    await expect(page.getByRole('heading', { level: 1, name: 'Apple Inc.' })).toBeVisible();
    await expect(star(page, 'AAPL')).toHaveAttribute('aria-pressed', 'false');
    await star(page, 'AAPL').click();
    await expect(star(page, 'AAPL')).toHaveAttribute('aria-pressed', 'true');

    await page.getByRole('link', { name: 'Markets', exact: true }).click();
    await expect(rows(page).first()).toBeVisible();
    await expect(star(page, 'AAPL')).toHaveAttribute('aria-pressed', 'true');
    await expectCount(page, 1);
  });

  test('Unknown symbol: /stocks/NOPE shows no "Watch NOPE" button', async ({ page }) => {
    await page.goto('/stocks/NOPE');
    await expect(
      page.getByRole('heading', { level: 1, name: 'No stock called NOPE' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Watch NOPE' })).toHaveCount(0);
    await expect(page.locator('[data-watch-star]')).toHaveCount(0);
  });

  test('Stock list still loading: an empty 40 x 40 px place, then the star in it', async ({
    page,
  }) => {
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    await page.route(STOCKS_URL, async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto('/stocks/AAPL');
    const slot = page.locator('[data-slot="watchlist-slot"]');
    await expect(slot).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Watch AAPL' })).toHaveCount(0);
    const box = await slot.boundingBox();
    expect(box?.width).toBe(40);
    expect(box?.height).toBe(40);
    await expect(slot).toBeEmpty();

    open();
    await expect(slot.getByRole('button', { name: 'Watch AAPL' })).toBeVisible();
  });
});

// --- The star is an accessible toggle ------------------------------------------------------

test.describe('The star is an accessible toggle', () => {
  test('Name and state: AAPL "Watch AAPL" is pressed, MSFT "Watch MSFT" is not', async ({
    page,
  }) => {
    await seedSymbols(page, ['AAPL']);
    await openMarkets(page);
    await show(page, 'AAPL');
    await expect(rows(page).filter({ has: star(page, 'AAPL') })).toHaveCount(1);
    await expect(star(page, 'AAPL')).toHaveAttribute('aria-pressed', 'true');
    await show(page, 'MSFT');
    await expect(rows(page).filter({ has: star(page, 'MSFT') })).toHaveCount(1);
    await expect(star(page, 'MSFT')).toHaveAttribute('aria-pressed', 'false');
  });

  test('Keyboard: Space presses the star, Enter releases it, the page of AAPL never opens', async ({
    page,
  }) => {
    await openMarkets(page);
    await show(page, 'AAPL');
    await page.keyboard.press('Tab'); // from the search box to the next control
    const target = star(page, 'AAPL');
    // Tab until the star has focus, the way a keyboard user would arrive: the toolbar (Stocks,
    // Pause, rows per tick, updates per second, the view options) comes first.
    for (
      let i = 0;
      i < 16 && !(await target.evaluate((el) => el === document.activeElement));
      i++
    ) {
      await page.keyboard.press('Tab');
    }
    await expect(target).toBeFocused();
    const outlined = await target.evaluate((el) => {
      const style = getComputedStyle(el);
      return (
        (style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0) ||
        style.boxShadow !== 'none'
      );
    });
    expect(outlined, 'the focused star shows an outline').toBe(true);

    await page.keyboard.press('Space');
    await expect(target).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Enter');
    await expect(target).toHaveAttribute('aria-pressed', 'false');
    expect(where(page)).toBe('/');
  });
});

// --- Each change is announced --------------------------------------------------------------

test.describe('Each change is announced', () => {
  test('Added, then removed: one polite live region reads each sentence', async ({ page }) => {
    await openMarkets(page);
    await show(page, 'AAPL');
    const live = announcer(page);
    await expect(live).toHaveCount(1);
    await expect(live).toHaveAttribute('aria-live', 'polite');
    await star(page, 'AAPL').click();
    await expect(live).toHaveText('AAPL added to your watchlist.');
    await star(page, 'AAPL').click();
    await expect(live).toHaveText('AAPL removed from your watchlist.');
    await star(page, 'AAPL').click();
    await expect(live).toHaveText('AAPL added to your watchlist.');
  });

  test('Not for another tab: the second page shows the star but says nothing about AAPL', async ({
    page,
    context,
  }) => {
    await openMarkets(page);
    const other = await context.newPage();
    await openMarkets(other);
    await show(page, 'AAPL');
    await star(page, 'AAPL').click();
    await expect(announcer(page)).toHaveText('AAPL added to your watchlist.');

    await expect(star(other, 'AAPL')).toHaveAttribute('aria-pressed', 'true', { timeout: 2000 });
    await expect(announcer(other)).not.toContainText('AAPL');
    await expect(announcer(other)).toHaveText('');
  });
});

// --- The watchlist is saved in this browser ------------------------------------------------

test.describe('The watchlist is saved in this browser', () => {
  test('Kept after a reload: both stars pressed, the count shows 2', async ({ page }) => {
    await openMarkets(page);
    await show(page, 'AAPL');
    await star(page, 'AAPL').click();
    await expect(star(page, 'AAPL')).toHaveAttribute('aria-pressed', 'true');
    await show(page, 'MSFT');
    await star(page, 'MSFT').click();
    await expect(star(page, 'MSFT')).toHaveAttribute('aria-pressed', 'true');
    await expectCount(page, 2);

    await page.reload();
    await expect(rows(page).first()).toBeVisible();
    await expectCount(page, 2);
    await expect(pressedStars(page).first()).toBeVisible();
    await show(page, 'AAPL');
    await expect(star(page, 'AAPL')).toHaveAttribute('aria-pressed', 'true');
    await show(page, 'MSFT');
    await expect(star(page, 'MSFT')).toHaveAttribute('aria-pressed', 'true');
  });

  test('What is stored: the key holds JSON equal to {"symbols":["AAPL"]}', async ({ page }) => {
    await openMarkets(page);
    expect(await stored(page)).toBeNull();
    await show(page, 'AAPL');
    await star(page, 'AAPL').click();
    await expect(star(page, 'AAPL')).toHaveAttribute('aria-pressed', 'true');
    const text = await stored(page);
    expect(JSON.parse(text ?? 'null')).toEqual({ symbols: ['AAPL'] });
    expect(text).toBe('{"symbols":["AAPL"]}');
  });
});

// --- Saved data is checked when it is read -------------------------------------------------

test.describe('Saved data is checked when it is read', () => {
  const noError = async (page: Page) => {
    await expect(page.getByText("Couldn't load the stock list")).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
  };

  test('Not JSON: rows with live prices, no star pressed, the count shows 0', async ({ page }) => {
    await seed(page, { [KEY]: '{not json' });
    await openMarkets(page);
    await expectFirstPrices(page);
    await expect(pressedStars(page)).toHaveCount(0);
    await expectCount(page, 0);
    await noError(page);
  });

  for (const value of ['["AAPL"]', '{"symbols":"AAPL"}']) {
    test(`Wrong shape ${value}: no star pressed, the count shows 0`, async ({ page }) => {
      await seed(page, { [KEY]: value });
      await openMarkets(page);
      await expectFirstPrices(page);
      await expect(pressedStars(page)).toHaveCount(0);
      await expectCount(page, 0);
      await noError(page);
    });
  }

  test('Some entries invalid: AAPL and MSFT are pressed, the count shows 2', async ({ page }) => {
    await seed(page, {
      [KEY]: '{"symbols":["AAPL",42,"aapl","AAPL",null,"MSFT"],"note":"x"}',
    });
    await openMarkets(page);
    await expectCount(page, 2);
    await show(page, 'AAPL');
    await expect(star(page, 'AAPL')).toHaveAttribute('aria-pressed', 'true');
    await show(page, 'MSFT');
    await expect(star(page, 'MSFT')).toHaveAttribute('aria-pressed', 'true');
    await noError(page);
  });

  test('Another version: a v0 value is not read and stays as it is', async ({ page }) => {
    await seed(page, { [KEY_V0]: '{"symbols":["AAPL"]}' });
    await openMarkets(page);
    await expectFirstPrices(page);
    await expect(pressedStars(page)).toHaveCount(0);
    await expectCount(page, 0);
    expect(await stored(page, KEY_V0)).toBe('{"symbols":["AAPL"]}');
    expect(await stored(page, KEY), 'reading writes nothing under v1').toBeNull();
  });
});

// --- Works without storage -----------------------------------------------------------------

test.describe('Works without storage', () => {
  test('Storage blocked: the star works, the Watchlist view shows the row and the note', async ({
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
    await openMarkets(page);
    await show(page, 'AAPL');
    await star(page, 'AAPL').click();
    await expect(star(page, 'AAPL')).toHaveAttribute('aria-pressed', 'true');
    await expectCount(page, 1);
    await expect(page.getByRole('alert')).toHaveCount(0);

    await watchTab(page).click();
    await expect(star(page, 'AAPL')).toBeVisible();
    await expect.poll(() => symbolsOfRows(page)).toEqual(['AAPL']);
    await expect(storageNote(page)).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('Storage full: the row and the note are shown after a failed write', async ({ page }) => {
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      };
    });
    await openMarkets(page);
    await show(page, 'AAPL');
    await star(page, 'AAPL').click();
    await expect(star(page, 'AAPL')).toHaveAttribute('aria-pressed', 'true');
    await watchTab(page).click();
    await expect.poll(() => symbolsOfRows(page)).toEqual(['AAPL']);
    await expect(storageNote(page)).toBeVisible();
  });

  test('Storage working: the note is not shown', async ({ page }) => {
    await openMarkets(page);
    await show(page, 'AAPL');
    await star(page, 'AAPL').click();
    await expect(star(page, 'AAPL')).toHaveAttribute('aria-pressed', 'true');
    await watchTab(page).click();
    await expect.poll(() => symbolsOfRows(page)).toEqual(['AAPL']);
    await expect(storageNote(page)).toHaveCount(0);
  });
});

// --- Other tabs follow ---------------------------------------------------------------------

test.describe('Other tabs follow', () => {
  test('Starred in another tab: within 2 seconds the second page shows the star and the count', async ({
    page,
    context,
  }) => {
    await openMarkets(page);
    const other = await context.newPage();
    await openMarkets(other);
    await show(page, 'AAPL');
    await star(page, 'AAPL').click();

    await show(other, 'AAPL');
    await expect(star(other, 'AAPL')).toHaveAttribute('aria-pressed', 'true', { timeout: 2000 });
    await expect(watchTab(other)).toHaveText(/^Watchlist\s*1$/, { timeout: 2000 });
  });

  test('Cleared in another tab: the second page shows the empty watchlist', async ({
    page,
    context,
  }) => {
    await openMarkets(page);
    await show(page, 'AAPL');
    await star(page, 'AAPL').click();
    await expect(star(page, 'AAPL')).toHaveAttribute('aria-pressed', 'true');
    expect(await stored(page)).toBe('{"symbols":["AAPL"]}');

    const other = await context.newPage();
    await openMarkets(other, '/?view=watchlist');
    await expect.poll(() => symbolsOfRows(other)).toEqual(['AAPL']);

    await page.evaluate(() => localStorage.clear());
    await expect(other.getByText('Your watchlist is empty')).toBeVisible({ timeout: 2000 });
    await expect(headline(other, '0 stocks in your watchlist')).toBeVisible();
  });

  test('Damaged value from another tab: this tab shows an empty watchlist without an error', async ({
    page,
    context,
  }) => {
    await seedSymbols(page, ['AAPL']);
    await openMarkets(page);
    await expectCount(page, 1);
    const other = await context.newPage();
    await openMarkets(other);

    await other.evaluate(([key]) => localStorage.setItem(key as string, '{not json'), [KEY]);
    await expectCount(page, 0);
    await expect(pressedStars(page)).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByText("Couldn't load the stock list")).toHaveCount(0);
    await expect(rows(page).first()).toBeVisible();
  });
});

// --- The Watchlist view --------------------------------------------------------------------

test.describe('The Watchlist view', () => {
  test('Switch to the watchlist and back: rows, address and header follow', async ({
    page,
    request,
  }) => {
    const stocks = await fetchStocks(request);
    await seedSymbols(page, ['AAPL', 'MSFT']);
    await openMarkets(page);
    await expect(allTab(page)).toHaveAttribute('aria-selected', 'true');
    await expect(headline(page, `${stocks.length} stocks`)).toBeVisible();

    await watchTab(page).click();
    await expect(watchTab(page)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => symbolsOfRows(page)).toEqual(['AAPL', 'MSFT']);
    expect(where(page)).toBe('/?view=watchlist');
    await expect(headline(page, '2 stocks in your watchlist')).toBeVisible();

    await allTab(page).click();
    await expect(allTab(page)).toHaveAttribute('aria-selected', 'true');
    await expect(headline(page, `${stocks.length} stocks`)).toBeVisible();
    await expect
      .poll(() => symbolsOfRows(page))
      .toEqual(
        bySymbol(stocks)
          .slice(0, (await symbolsOfRows(page)).length)
          .map((s) => s.symbol),
      );
    expect(where(page)).toBe('/');
  });

  test('From the address: Watchlist is selected with the only row, and a reload keeps it', async ({
    page,
  }) => {
    await seedSymbols(page, ['AAPL']);
    await openMarkets(page, '/?view=watchlist');
    await expect(watchTab(page)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => symbolsOfRows(page)).toEqual(['AAPL']);

    await page.reload();
    await expect(rows(page).first()).toBeVisible();
    await expect(watchTab(page)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => symbolsOfRows(page)).toEqual(['AAPL']);
  });

  test('Unknown view in the address: All is selected, every stock is shown, the address is /', async ({
    page,
    request,
  }) => {
    const stocks = await fetchStocks(request);
    await page.goto('/?view=nope');
    await expect(rows(page).first()).toBeVisible();
    await expect(allTab(page)).toHaveAttribute('aria-selected', 'true');
    await expect(headline(page, `${stocks.length} stocks`)).toBeVisible();
    await expect.poll(() => where(page)).toBe('/');
  });

  test('Back to the watchlist: the view and its rows come back at /?view=watchlist', async ({
    page,
  }) => {
    await seedSymbols(page, ['AAPL', 'MSFT']);
    await openMarkets(page, '/?view=watchlist');
    await expect.poll(() => symbolsOfRows(page)).toEqual(['AAPL', 'MSFT']);
    await rowLink(page, 'MSFT').click();
    await expect(page).toHaveURL(/\/stocks\/MSFT$/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    await page.goBack();
    await expect.poll(() => where(page)).toBe('/?view=watchlist');
    await expect(watchTab(page)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => symbolsOfRows(page)).toEqual(['AAPL', 'MSFT']);
  });

  test('Name of the option: with AAPL and MSFT saved, the accessible name is "Watchlist 2"', async ({
    page,
  }) => {
    await seedSymbols(page, ['AAPL', 'MSFT']);
    await openMarkets(page);
    await expect(page.getByRole('tab', { name: 'Watchlist 2', exact: true })).toHaveCount(1);
    await expect(watchTab(page)).toHaveAccessibleName('Watchlist 2');
  });

  test('Keyboard on the switch: the right arrow moves focus and selection to Watchlist', async ({
    page,
  }) => {
    await seedSymbols(page, ['AAPL']);
    await openMarkets(page);
    await allTab(page).focus();
    await expect(allTab(page)).toBeFocused();
    await expect(allTab(page)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(watchTab(page)).toBeFocused();
    await expect(watchTab(page)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => symbolsOfRows(page)).toEqual(['AAPL']);
    expect(where(page)).toBe('/?view=watchlist');
  });
});

// --- Search and sort inside the watchlist --------------------------------------------------

test.describe('Search and sort inside the watchlist', () => {
  test('Search: "ms" leaves MSFT and the header reads 1 of 3', async ({ page }) => {
    await seedSymbols(page, ['AAPL', 'MSFT', 'NVDA']);
    await openMarkets(page, '/?view=watchlist');
    await expect.poll(() => symbolsOfRows(page)).toEqual(['AAPL', 'MSFT', 'NVDA']);
    await search(page).fill('ms');
    await expect.poll(() => symbolsOfRows(page)).toEqual(['MSFT']);
    await expect(headline(page, '1 of 3 stocks in your watchlist')).toBeVisible();
  });

  test('No match: the message and a "Clear search" button', async ({ page }) => {
    await seedSymbols(page, ['AAPL']);
    await openMarkets(page, '/?view=watchlist');
    await search(page).fill('zzz');
    await expect(page.getByText('No stocks match “zzz”')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Clear search' })).toBeVisible();
  });

  test('Sort: Sector twice gives AAPL then JPM, descending', async ({ page }) => {
    await seedSymbols(page, ['AAPL', 'JPM']);
    await openMarkets(page, '/?view=watchlist');
    const sector = page.getByRole('columnheader', { name: 'Sector' });
    await sector.getByRole('button').click();
    await expect(sector).toHaveAttribute('aria-sort', 'ascending');
    await expect.poll(() => symbolsOfRows(page)).toEqual(['JPM', 'AAPL']);
    await sector.getByRole('button').click();
    await expect(sector).toHaveAttribute('aria-sort', 'descending');
    await expect.poll(() => symbolsOfRows(page)).toEqual(['AAPL', 'JPM']);
  });

  test('Kept when switching: the search text and the sort stay in the Watchlist view', async ({
    page,
  }) => {
    await seedSymbols(page, ['AAPL', 'MSFT']);
    await openMarkets(page);
    const sector = page.getByRole('columnheader', { name: 'Sector' });
    await sector.getByRole('button').click();
    await sector.getByRole('button').click();
    await expect(sector).toHaveAttribute('aria-sort', 'descending');
    await search(page).fill('a');

    await watchTab(page).click();
    await expect(watchTab(page)).toHaveAttribute('aria-selected', 'true');
    await expect(search(page)).toHaveValue('a');
    await expect(sector).toHaveAttribute('aria-sort', 'descending');
    // Technology (AAPL, MSFT) both match "a" in their symbol or name; sorting is Z to A.
    await expect(rows(page).first()).toBeVisible();

    await allTab(page).click();
    await expect(search(page)).toHaveValue('a');
    await expect(sector).toHaveAttribute('aria-sort', 'descending');
  });
});

// --- Only visible watchlist rows are subscribed --------------------------------------------

test.describe('Only visible watchlist rows are subscribed', () => {
  test('Switching subscribes the watchlist: AAPL, MSFT and ZTS exactly, within 150 ms', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    // Timestamps are taken inside the page (one clock), so the 150 ms is not widened by polling.
    await page.addInitScript(() => {
      const w = window as unknown as {
        __sends: Array<{ at: number; type?: string }>;
        __clickAt: number;
      };
      w.__sends = [];
      w.__clickAt = 0;
      const send = WebSocket.prototype.send;
      WebSocket.prototype.send = function (data: Parameters<WebSocket['send']>[0]) {
        try {
          const type = (JSON.parse(String(data)) as { type?: string }).type;
          w.__sends.push({ at: performance.now(), type });
        } catch {
          // not JSON: nothing to record
        }
        return send.call(this, data);
      };
      document.addEventListener('click', () => (w.__clickAt = performance.now()), true);
    });
    await seedSymbols(page, ['AAPL', 'MSFT', 'ZTS']);
    await openMarkets(page);
    await expect.poll(() => spy.subscribed().length).toBeGreaterThan(3);

    await watchTab(page).click();
    await expect
      .poll(() => [...spy.subscribed()].sort(), { timeout: 2000 })
      .toEqual(['AAPL', 'MSFT', 'ZTS']);
    const lateness = await page.evaluate(() => {
      const w = window as unknown as {
        __sends: Array<{ at: number; type?: string }>;
        __clickAt: number;
      };
      const after = w.__sends.filter(
        (m) => m.at >= w.__clickAt && (m.type === 'subscribe' || m.type === 'unsubscribe'),
      );
      return after.length ? Math.max(...after.map((m) => m.at)) - w.__clickAt : null;
    });
    expect(lateness).not.toBeNull();
    expect(lateness).toBeLessThan(150);
    expect(spy.connections).toBe(1);
  });
});

// --- Empty watchlist -----------------------------------------------------------------------

test.describe('Empty watchlist', () => {
  test('Nothing saved: the message, the header, and "Show all stocks" back to All', async ({
    page,
    request,
  }) => {
    const stocks = await fetchStocks(request);
    await openMarkets(page);
    await watchTab(page).click();
    await expect(page.getByText('Your watchlist is empty')).toBeVisible();
    await expect(page.getByText('Press the star next to a stock to add it here.')).toBeVisible();
    await expect(headline(page, '0 stocks in your watchlist')).toBeVisible();

    await showAll(page).click();
    await expect(allTab(page)).toHaveAttribute('aria-selected', 'true');
    await expect(headline(page, `${stocks.length} stocks`)).toBeVisible();
    await expect(rows(page).first()).toBeVisible();
    expect(where(page)).toBe('/');
  });

  test('Nothing saved, with search text: still the empty message, the header reads 0 stocks', async ({
    page,
  }) => {
    await openMarkets(page, '/?view=watchlist');
    await expect(page.getByText('Your watchlist is empty')).toBeVisible();
    await search(page).fill('zzz');
    await expect(search(page)).toHaveValue('zzz');
    await expect(page.getByText('Your watchlist is empty')).toBeVisible();
    await expect(page.getByText(/No stocks match/)).toHaveCount(0);
    await expect(headline(page, '0 stocks in your watchlist')).toBeVisible();
  });
});

// --- Removing in the Watchlist view --------------------------------------------------------

test.describe('Removing in the Watchlist view', () => {
  test('A middle row: focus moves to the star of NVDA', async ({ page }) => {
    await seedSymbols(page, ['AAPL', 'MSFT', 'NVDA']);
    await openMarkets(page, '/?view=watchlist');
    await expect.poll(() => symbolsOfRows(page)).toEqual(['AAPL', 'MSFT', 'NVDA']);
    await star(page, 'MSFT').focus();
    await expect(star(page, 'MSFT')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => symbolsOfRows(page)).toEqual(['AAPL', 'NVDA']);
    await expect(star(page, 'NVDA')).toBeFocused();
    await expect(headline(page, '2 stocks in your watchlist')).toBeVisible();
  });

  test('The last row: focus moves to the star of MSFT', async ({ page }) => {
    await seedSymbols(page, ['AAPL', 'MSFT', 'NVDA']);
    await openMarkets(page, '/?view=watchlist');
    await expect.poll(() => symbolsOfRows(page)).toEqual(['AAPL', 'MSFT', 'NVDA']);
    await star(page, 'NVDA').focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => symbolsOfRows(page)).toEqual(['AAPL', 'MSFT']);
    await expect(star(page, 'MSFT')).toBeFocused();
  });

  test('The only row: the empty watchlist is shown and focus is on "Show all stocks"', async ({
    page,
  }) => {
    await seedSymbols(page, ['AAPL']);
    await openMarkets(page, '/?view=watchlist');
    await expect.poll(() => symbolsOfRows(page)).toEqual(['AAPL']);
    await star(page, 'AAPL').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Your watchlist is empty')).toBeVisible();
    await expect(showAll(page)).toBeFocused();
  });

  test('The last match of a search: no match message, focus on "Clear search", header 0 of 2', async ({
    page,
  }) => {
    await seedSymbols(page, ['AAPL', 'MSFT', 'NVDA']);
    await openMarkets(page, '/?view=watchlist');
    await expect.poll(() => symbolsOfRows(page)).toEqual(['AAPL', 'MSFT', 'NVDA']);
    await search(page).fill('ms');
    await expect.poll(() => symbolsOfRows(page)).toEqual(['MSFT']);
    await star(page, 'MSFT').focus();
    await expect(star(page, 'MSFT')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByText('No stocks match “ms”')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Clear search' })).toBeFocused();
    await expect(headline(page, '0 of 2 stocks in your watchlist')).toBeVisible();
  });

  test('A removal by mouse in All moves no focus away from the star', async ({ page }) => {
    await seedSymbols(page, ['AAPL']);
    await openMarkets(page);
    await show(page, 'AAPL');
    await star(page, 'AAPL').click();
    await expect(star(page, 'AAPL')).toHaveAttribute('aria-pressed', 'false');
    await expect(star(page, 'AAPL')).toBeFocused();
  });
});

// --- Saved stocks the list does not hold ---------------------------------------------------

test.describe('Saved stocks the list does not hold', () => {
  test('Hidden and kept: ZZZZ is left out, stays saved, and follows a new star', async ({
    page,
  }) => {
    await seed(page, { [KEY]: '{"symbols":["AAPL","ZZZZ"]}' });
    await openMarkets(page, '/?view=watchlist');
    await expect.poll(() => symbolsOfRows(page)).toEqual(['AAPL']);
    await expectCount(page, 1);
    await expect(headline(page, '1 stock in your watchlist')).toBeVisible();

    await allTab(page).click();
    await show(page, 'MSFT');
    await star(page, 'MSFT').click();
    await expect(star(page, 'MSFT')).toHaveAttribute('aria-pressed', 'true');
    await expect
      .poll(
        async () => (JSON.parse((await stored(page)) ?? '{}') as { symbols?: string[] }).symbols,
      )
      .toEqual(['AAPL', 'ZZZZ', 'MSFT']);
  });
});

// --- Watchlist layout ----------------------------------------------------------------------

test.describe('Watchlist layout on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('Phone: 68 px cards, no sideways scroll, taps over at least 40 px on stars and options', async ({
    page,
  }) => {
    await seedSymbols(page, ['AAPL', 'MSFT', 'NVDA']);
    await openMarkets(page, '/?view=watchlist');
    await expect.poll(() => symbolsOfRows(page)).toEqual(['AAPL', 'MSFT', 'NVDA']);
    const heights = await page.evaluate(() =>
      [...document.querySelectorAll('ul[aria-label="Stocks"] > li')].map(
        (row) => row.getBoundingClientRect().height,
      ),
    );
    expect(heights).toEqual([68, 68, 68]);
    const widths = await page.evaluate(() => ({
      page: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    }));
    expect(widths.page).toBeLessThanOrEqual(widths.viewport);

    const controls: Record<string, Locator> = {
      'All option': allTab(page),
      'Watchlist option': watchTab(page),
      'star AAPL': star(page, 'AAPL'),
      'star MSFT': star(page, 'MSFT'),
      'star NVDA': star(page, 'NVDA'),
    };
    for (const [name, locator] of Object.entries(controls)) {
      await expect(locator, `${name} exists`).toHaveCount(1);
      expect.soft(await reach(locator), `${name} tap area height`).toBeGreaterThanOrEqual(40);
    }
  });
});

// --- navigation ----------------------------------------------------------------------------

test.describe('Back and Forward with the Watchlist view', () => {
  test('View changes do not pile up: one Back from the view switches returns to the page of AAPL', async ({
    page,
  }) => {
    await page.goto('/stocks/AAPL');
    await expect(page.getByRole('heading', { level: 1, name: 'Apple Inc.' })).toBeVisible();
    await page.getByRole('link', { name: 'Markets', exact: true }).click();
    await expect(rows(page).first()).toBeVisible();
    await watchTab(page).click();
    await expect.poll(() => where(page)).toBe('/?view=watchlist');
    await allTab(page).click();
    await expect.poll(() => where(page)).toBe('/');

    await page.goBack();
    await expect(page).toHaveURL(/\/stocks\/AAPL$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Apple Inc.' })).toBeVisible();
  });
});

import { expect, type Page, test } from '@playwright/test';
import { connectionChip, historyUrl, spyOnSocket, startWithSummaryHidden } from './support.ts';

// Browser scenarios of openspec/changes/hardening/specs (stock-list and stock-detail). Each test
// names the requirement it covers. Everything runs against the real server on 8180 and the dev
// server on 5180; `page.route` and `routeWebSocket` change only what the page sees. Live data is
// waited for with polls, never with fixed sleeps; the one delay inside a route handler stands for
// a slow download.

const PRICE = /^\$[\d,]+\.\d{2}$/;
const CHART_CODE = /\/src\/detail\/chart\/PriceChart\.tsx/;
const PHONE = { width: 375, height: 812 } as const;
const DESKTOP = { width: 1280, height: 800 } as const;

const search = (page: Page) => page.getByRole('textbox', { name: 'Search stocks' });
const card = (page: Page, symbol: string) =>
  page.locator('ul[aria-label="Stocks"] > li').filter({ hasText: symbol });
/** The company name inside a phone card: the second line of its link. */
const cardName = (page: Page, symbol: string) => card(page, symbol).locator('span.truncate').nth(1);
const RANGE_NAME: Record<string, string> = {
  '1D': 'Past day',
  '1W': 'Past week',
  '1M': 'Past month',
  '1Y': 'Past year',
};
/** A range card: a tab whose name starts with the range's name ("Past week +1.2% ..."). */
const tab = (page: Page, range: string) =>
  page.getByRole('tab', { name: new RegExp(`^${RANGE_NAME[range]}\\b`) });
const credit = (page: Page) => page.getByRole('link', { name: 'Chart by TradingView' });
const canvas = (page: Page) => page.getByTestId('chart-card').locator('canvas').first();

const where = (page: Page) => {
  const url = new URL(page.url());
  return `${url.pathname}${url.search}`;
};

async function widthOf(locator: ReturnType<typeof cardName>): Promise<number> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('the element has no box');
  return box.width;
}

// --- stock-list: A card keeps its layout when prices arrive ---------------------------------

test.describe('A card keeps its layout when prices arrive', () => {
  test.use({ viewport: PHONE, hasTouch: true });

  test('First price: the name of the BRK.B card is as wide as before, within 1 px', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    spy.holdPrices = true;
    await startWithSummaryHidden(page);
    await page.goto('/');
    await expect(connectionChip(page)).toHaveText('Live');
    await search(page).fill('BRK.B');
    await expect(card(page, 'BRK.B')).toBeVisible();
    await expect(card(page, 'BRK.B')).toContainText('—');
    await expect(card(page, 'BRK.B').getByText(PRICE)).toHaveCount(0);
    const before = await widthOf(cardName(page, 'BRK.B'));

    // The prices come now: the next quotes batch that holds BRK.B shows its first price. A new
    // subscribe (clearing and typing the search again) asks the server for a snapshot.
    spy.holdPrices = false;
    await search(page).fill('');
    await search(page).fill('BRK.B');
    await expect(card(page, 'BRK.B').getByText(PRICE)).toBeVisible({ timeout: 15_000 });
    expect(Math.abs((await widthOf(cardName(page, 'BRK.B'))) - before)).toBeLessThanOrEqual(1);
    // design.md: a card stays 68 px
    const box = await card(page, 'BRK.B').boundingBox();
    expect(box?.height).toBe(68);
  });

  test('Longer price: the name is as wide as before when $9.99 becomes $1,234.56', async ({
    page,
  }) => {
    // The page talks to a stand-in server for prices: the real `hello` is kept, the real prices
    // are dropped, and the test sends the two prices itself.
    let send: (message: unknown) => void = () => {};
    await page.routeWebSocket(/\/ws\?v=1$/, (route) => {
      const server = route.connectToServer();
      send = (message) => route.send(JSON.stringify(message));
      route.onMessage((raw) => server.send(raw));
      server.onMessage((raw) => {
        const type = (JSON.parse(String(raw)) as { type?: string }).type;
        if (type !== 'snapshot' && type !== 'quotes') route.send(raw);
      });
      route.onClose((code, reason) => server.close({ code: code === 1005 ? 1000 : code, reason }));
      server.onClose((code, reason) => route.close({ code: code === 1005 ? 1000 : code, reason }));
    });
    const quote = (price: number, ts: number) => ({
      symbol: 'BRK.B',
      price,
      change: 0.5,
      changePercent: 0.5,
      ts,
    });
    await page.goto('/');
    await expect(connectionChip(page)).toHaveText('Live');
    await search(page).fill('BRK.B');
    await expect(card(page, 'BRK.B')).toBeVisible();

    const now = Date.now();
    send({ type: 'snapshot', quotes: [quote(9.99, now)] });
    await expect(card(page, 'BRK.B').getByText('$9.99', { exact: true })).toBeVisible();
    const before = await widthOf(cardName(page, 'BRK.B'));

    send({ type: 'quotes', seq: 1, quotes: [quote(1234.56, now + 1000)] });
    await expect(card(page, 'BRK.B').getByText('$1,234.56', { exact: true })).toBeVisible();
    expect(Math.abs((await widthOf(cardName(page, 'BRK.B'))) - before)).toBeLessThanOrEqual(1);
  });
});

// --- stock-list: Empty states have a visible outline ----------------------------------------

/** The contrast of the empty state's border with the background behind it, in the page. */
async function outlineContrast(page: Page): Promise<number> {
  return page.locator('[data-slot="empty"]').evaluate((el) => {
    const toRgba = (css: string): [number, number, number, number] => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data as unknown as number[];
      return [r as number, g as number, b as number, (a as number) / 255];
    };
    const luminance = ([r, g, b]: number[]) => {
      const lin = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * lin(r as number) + 0.7152 * lin(g as number) + 0.0722 * lin(b as number);
    };
    const style = getComputedStyle(el);
    if (style.borderTopStyle === 'none' || Number.parseFloat(style.borderTopWidth) === 0) return 0;
    const border = toRgba(style.borderTopColor);
    // The background behind the border: the first ancestor that paints one.
    let behind: [number, number, number, number] = [255, 255, 255, 1];
    for (let node = el.parentElement; node; node = node.parentElement) {
      const color = toRgba(getComputedStyle(node).backgroundColor);
      if (color[3] > 0) {
        behind = color;
        break;
      }
    }
    const a = luminance(border);
    const b = luminance(behind);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
}

test.describe('Empty states have a visible outline', () => {
  for (const [name, viewport] of Object.entries({ desktop: DESKTOP, phone: PHONE })) {
    test.describe(`at ${viewport.width} x ${viewport.height}`, () => {
      test.use({ viewport });

      test(`No match (${name}): the border of the empty state has a contrast of at least 3:1`, async ({
        page,
      }) => {
        await page.goto('/');
        await expect(page.getByText(/^\d+ stocks$/)).toBeVisible();
        await search(page).fill('zzz');
        await expect(page.getByText('No stocks match “zzz”')).toBeVisible();
        const empty = page.locator('[data-slot="empty"]');
        await expect(empty).toHaveCSS('border-top-style', /solid|dashed/);
        expect(await outlineContrast(page)).toBeGreaterThanOrEqual(3);
      });

      test(`Empty watchlist (${name}): the border of the empty state has a contrast of at least 3:1`, async ({
        page,
      }) => {
        await page.goto('/?view=watchlist');
        await expect(page.getByText('Your watchlist is empty')).toBeVisible();
        const empty = page.locator('[data-slot="empty"]');
        await expect(empty).toHaveCSS('border-top-style', /solid|dashed/);
        expect(await outlineContrast(page)).toBeGreaterThanOrEqual(3);
      });
    });
  }
});

// --- stock-detail: Changing the range keeps the rest of the address -------------------------

test.describe('Changing the range keeps the rest of the address', () => {
  test('Other parameters kept as written', async ({ page }) => {
    await page.goto('/stocks/AAPL?note=a%20b&range=1D&x=1');
    await expect(tab(page, '1D')).toHaveAttribute('aria-selected', 'true');
    await tab(page, '1W').click();
    await expect(tab(page, '1W')).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => where(page)).toBe('/stocks/AAPL?note=a%20b&range=1W&x=1');
  });

  test('No range yet', async ({ page }) => {
    await page.goto('/stocks/AAPL?note=a%20b');
    await expect(tab(page, '1D')).toHaveAttribute('aria-selected', 'true');
    await tab(page, '1M').click();
    await expect(tab(page, '1M')).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => where(page)).toBe('/stocks/AAPL?note=a%20b&range=1M');
  });

  test('Unknown range removed without touching the rest', async ({ page }) => {
    await page.goto('/stocks/AAPL?note=a%20b&range=5Y');
    await expect(tab(page, '1D')).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => where(page)).toBe('/stocks/AAPL?note=a%20b');
  });
});

// --- stock-detail: The chart credit is shown with the chart ---------------------------------

test.describe('The chart credit is shown with the chart', () => {
  test('While the chart code loads the credit is absent; once drawn it is shown under the chart', async ({
    page,
  }) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let requested = false;
    await page.route(CHART_CODE, async (route) => {
      requested = true;
      await gate;
      await route.continue();
    });
    await page.goto('/stocks/AAPL');
    // The page is waiting for the chart's file: the history may be in, the chart is not.
    await expect.poll(() => requested).toBe(true);
    await expect(page.getByTestId('chart-card')).toBeVisible();
    await expect(canvas(page)).toHaveCount(0);
    await expect(credit(page)).toHaveCount(0);

    release();
    await expect(canvas(page)).toBeVisible({ timeout: 15_000 });
    await expect(credit(page)).toBeVisible();
    const chart = await canvas(page).boundingBox();
    const mark = await credit(page).boundingBox();
    expect((mark?.y ?? 0) >= (chart?.y ?? 0) + (chart?.height ?? 0) - 1).toBe(true);
  });

  test('History failed: the credit is absent', async ({ page }) => {
    await page.route(historyUrl('AAPL'), (route) => route.fulfill({ status: 500, body: '{}' }));
    await page.goto('/stocks/AAPL');
    await expect(page.getByText("Couldn't load the price history")).toBeVisible({
      timeout: 15_000,
    });
    await expect(credit(page)).toHaveCount(0);
  });

  test('The chart code failed: the credit is absent', async ({ page }) => {
    await page.route(CHART_CODE, (route) => route.abort('failed'));
    await page.goto('/stocks/AAPL');
    await expect(page.getByText("Couldn't load the chart")).toBeVisible({ timeout: 15_000 });
    await expect(credit(page)).toHaveCount(0);
  });
});

// --- navigation: A screen that fails to render shows an error -------------------------------

test.describe('A screen that fails to render shows an error', () => {
  test('Keyboard and screen reader: Tab reaches Reload page and Go to Markets, each with a visible focus outline', async ({
    page,
  }) => {
    // The real stock page, with its title-row star made to throw while rendering. The dev server
    // serves each source file on its own, so the replaced module is what the page loads.
    await page.route(/\/src\/watchlist\/WatchStar\.tsx/, (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: 'export const WatchStar = () => { throw new Error("title row failed"); };',
      }),
    );
    await page.goto('/stocks/AAPL');
    const heading = page.getByRole('heading', { level: 1, name: 'Something went wrong' });
    await expect(heading).toBeVisible();

    const outlined = () =>
      page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el) return { label: 'none', outlined: false };
        const style = getComputedStyle(el);
        const outline = style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0;
        const ring = style.boxShadow !== 'none';
        return { label: el.textContent?.trim() ?? el.tagName, outlined: outline || ring };
      });

    const seen = new Map<string, boolean>();
    for (let i = 0; i < 4 && seen.size < 2; i++) {
      await page.keyboard.press('Tab');
      const stop = await outlined();
      if (stop.label === 'Reload page' || stop.label === 'Go to Markets')
        seen.set(stop.label, stop.outlined);
    }
    expect([...seen.keys()].sort()).toEqual(['Go to Markets', 'Reload page']);
    expect(seen.get('Reload page'), 'Reload page shows a focus outline').toBe(true);
    expect(seen.get('Go to Markets'), 'Go to Markets shows a focus outline').toBe(true);
  });
});

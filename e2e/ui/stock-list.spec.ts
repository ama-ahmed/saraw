import { mkdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { connectionChip, STOCKS_URL, spyOnSocket, startWithSummaryHidden } from '../support.ts';

// Screens of the stock list in six states and two sizes, with axe on each, and the tab order.
// Screenshots go to test-results/screens/stock-list/<state>-<viewport>.png.

const SCREENS = new URL('../../test-results/screens/stock-list/', import.meta.url).pathname;
const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 375, height: 812 },
} as const;

const chip = connectionChip;
const PRICE = /^\$[\d,]+\.\d{2}$/;

type Setup = (
  page: Page,
  context: import('@playwright/test').BrowserContext,
) => Promise<() => void>;

/** Each state leaves the page showing it, and returns what to call before the test ends. */
const STATES: Record<string, Setup> = {
  async live(page) {
    await page.goto('/');
    await expect(
      page.getByRole('cell', { name: PRICE }).or(page.getByText(PRICE)).first(),
    ).toBeVisible();
    await expect(chip(page)).toHaveText('Live');
    return () => {};
  },
  async loading(page) {
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    await page.route(STOCKS_URL, async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto('/');
    // Under the load of the whole suite, the first paint of the app can take longer than the
    // default 5 s (the other states wait 15 s too).
    await expect(page.getByTestId('list-skeleton')).toBeVisible({ timeout: 15_000 });
    return open;
  },
  async empty(page) {
    await page.goto('/');
    await expect(page.getByText(/^\d+ stocks$/)).toBeVisible();
    await page.getByRole('textbox', { name: 'Search stocks' }).fill('zzz');
    await expect(page.getByText('No stocks match “zzz”')).toBeVisible();
    return () => {};
  },
  async error(page) {
    await page.route(STOCKS_URL, (route) => route.fulfill({ status: 500, body: '{}' }));
    await page.goto('/');
    await expect(page.getByText("Couldn't load the stock list")).toBeVisible({ timeout: 15_000 });
    return () => {};
  },
  async reconnecting(page) {
    const spy = await spyOnSocket(page);
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await expect(page.getByText(PRICE).first()).toBeVisible();
    spy.holdNewConnections();
    spy.drop();
    await expect(chip(page)).toHaveText('Reconnecting');
    await expect(page.getByText('Reconnecting to live prices.')).toBeVisible();
    return () => spy.release();
  },
  async offline(page, context) {
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    await expect(page.getByText(PRICE).first()).toBeVisible();
    await context.setOffline(true);
    await expect(chip(page)).toHaveText('Offline');
    await expect(page.getByText("You're offline.")).toBeVisible();
    return () => {};
  },
};

mkdirSync(SCREENS, { recursive: true });

for (const [viewportName, viewport] of Object.entries(VIEWPORTS)) {
  test.describe(`stock list screens at ${viewport.width} x ${viewport.height}`, () => {
    test.use({ viewport, reducedMotion: 'reduce' });
    // On a phone the cards sit under the summary, off screen and without prices: fold it.
    if (viewportName === 'phone') test.beforeEach(({ page }) => startWithSummaryHidden(page));

    for (const [state, setup] of Object.entries(STATES)) {
      test(`@ui ${state}-${viewportName}: screenshot and axe`, async ({ page, context }, info) => {
        const finish = await setup(page, context);
        // Wait for running animations and transitions, so the shot shows the state at rest.
        await expect
          .poll(() => page.evaluate(() => document.getAnimations().length), { timeout: 15_000 })
          .toBe(0);

        await page.screenshot({ path: `${SCREENS}${state}-${viewportName}.png` });

        const results = await new AxeBuilder({ page }).analyze();
        const blocking = results.violations.filter(
          (v) => v.impact === 'serious' || v.impact === 'critical',
        );
        const others = results.violations.filter(
          (v) => v.impact !== 'serious' && v.impact !== 'critical',
        );
        if (others.length > 0) {
          const list = others.map((v) => `${v.impact}: ${v.id} (${v.nodes.length})`).join('; ');
          console.log(`axe, ${state} ${viewportName}, minor or moderate: ${list}`);
          info.annotations.push({ type: 'axe (not blocking)', description: list });
        }
        expect(
          blocking.map((v) => ({
            id: `${v.impact} ${v.id}`,
            help: v.help,
            targets: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
          })),
        ).toEqual([]);
        finish();
      });
    }
  });
}

test.describe('stock list keyboard access at 1280 x 800', () => {
  test.use({ viewport: VIEWPORTS.desktop });

  test('@ui tab order reaches Stream settings, Pause, Hide summary, search, Sector, the table box and both sort headers with an outline', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByText(PRICE).first()).toBeVisible();

    const stops: Array<{ label: string; outlined: boolean }> = [];
    // The sector tiles (one stop each) sit between the header and the filters.
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab');
      stops.push(
        await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el) return { label: 'none', outlined: false };
          const style = getComputedStyle(el);
          const outline =
            style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0;
          const ring = style.boxShadow !== 'none';
          const text = el.textContent?.trim() ?? '';
          const label =
            el.id === 'stock-search'
              ? 'search'
              : el.id === 'sector-filter'
                ? 'Sector'
                : el.getAttribute('aria-label') === 'Stock list'
                  ? 'table box'
                  : text.startsWith('Stream settings')
                    ? 'Stream settings'
                    : el.closest('th')
                      ? `header:${text}`
                      : (text || el.tagName).slice(0, 30);
          return { label, outlined: outline || ring };
        }),
      );
      if (stops.at(-1)?.label === 'header:Sector') break;
    }

    const labels = stops.map((s) => s.label);
    const wanted = [
      'Stream settings',
      'Pause',
      'Hide summary',
      'search',
      'Sector',
      'table box',
      'header:Symbol',
      'header:Sector',
    ];
    // The wanted stops appear in this order; other stops (the sector tiles) may sit between.
    let from = 0;
    for (const label of wanted) {
      const at = labels.indexOf(label, from);
      expect(at, `${label} in tab order ${labels.join(' > ')}`).toBeGreaterThanOrEqual(from);
      from = at + 1;
      expect(stops[at]?.outlined, `${label} shows a focus outline`).toBe(true);
    }
  });
});

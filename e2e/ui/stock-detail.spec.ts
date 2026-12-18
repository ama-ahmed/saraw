import { mkdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { connectionChip, historyUrl } from '../support.ts';

// Screens of the stock page in four states and two sizes, with axe on each, and the tab order.
// Screenshots go to test-results/screens/stock-detail/<state>-<viewport>.png.

const SCREENS = new URL('../../test-results/screens/stock-detail/', import.meta.url).pathname;
const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 375, height: 812 },
} as const;

const PRICE = /^\$[\d,]+\.\d{2}$/;
const livePrice = (page: Page) => page.getByTestId('live-price');
const canvas = (page: Page) => page.getByTestId('chart-card').locator('canvas').first();

type Setup = (page: Page) => Promise<() => void>;

/** Each state leaves the page showing it, and returns what to call before the test ends. */
const STATES: Record<string, Setup> = {
  async live(page) {
    await page.goto('/stocks/AAPL');
    await expect(livePrice(page)).toHaveText(PRICE);
    await expect(canvas(page)).toBeVisible({ timeout: 15_000 });
    await expect(connectionChip(page)).toHaveText('Live');
    return () => {};
  },
  async loading(page) {
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    await page.route(historyUrl('AAPL'), async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto('/stocks/AAPL');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Apple Inc.');
    await expect(page.getByTestId('chart-placeholder')).toBeVisible();
    return open;
  },
  async 'history-error'(page) {
    await page.route(historyUrl('AAPL'), (route) => route.fulfill({ status: 500, body: '{}' }));
    await page.goto('/stocks/AAPL');
    await expect(page.getByText("Couldn't load the price history")).toBeVisible({
      timeout: 15_000,
    });
    await expect(livePrice(page)).toHaveText(PRICE);
    return () => {};
  },
  async 'not-found'(page) {
    await page.goto('/stocks/NOPE');
    await expect(
      page.getByRole('heading', { level: 1, name: 'No stock called NOPE' }),
    ).toBeVisible();
    return () => {};
  },
};

mkdirSync(SCREENS, { recursive: true });

for (const [viewportName, viewport] of Object.entries(VIEWPORTS)) {
  test.describe(`stock page screens at ${viewport.width} x ${viewport.height}`, () => {
    test.use({ viewport, reducedMotion: 'reduce' });

    for (const [state, setup] of Object.entries(STATES)) {
      test(`@ui ${state}-${viewportName}: screenshot and axe`, async ({ page }, info) => {
        const finish = await setup(page);
        // Wait for running animations and transitions, so the shot shows the state at rest.
        await expect
          .poll(() => page.evaluate(() => document.getAnimations().length), { timeout: 5000 })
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

test.describe('stock page keyboard access at 1280 x 800', () => {
  test.use({ viewport: VIEWPORTS.desktop });

  test('@ui tab order reaches the Markets link and the selected range tab with an outline', async ({
    page,
  }) => {
    await page.goto('/stocks/AAPL');
    await expect(livePrice(page)).toHaveText(PRICE);

    const stops: Array<{ label: string; outlined: boolean }> = [];
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      stops.push(
        await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el) return { label: 'none', outlined: false };
          const style = getComputedStyle(el);
          const outline =
            style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0;
          const ring = style.boxShadow !== 'none';
          const label =
            el.getAttribute('role') === 'tab'
              ? `tab:${el.firstElementChild?.textContent?.trim()}`
              : (el.textContent?.trim() || el.tagName).slice(0, 30);
          return { label, outlined: outline || ring };
        }),
      );
      if (stops.at(-1)?.label === 'tab:Past day') break;
    }

    const labels = stops.map((s) => s.label);
    // The wanted stops appear in this order; other stops (Simulated prices) may sit between.
    let from = 0;
    for (const label of ['Markets', 'tab:Past day']) {
      const at = labels.indexOf(label, from);
      expect(at, `${label} in tab order ${labels.join(' > ')}`).toBeGreaterThanOrEqual(from);
      from = at + 1;
      expect(stops[at]?.outlined, `${label} shows a focus outline`).toBe(true);
    }
  });
});

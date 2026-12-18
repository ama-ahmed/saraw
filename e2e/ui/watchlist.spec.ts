import { mkdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { connectionChip, startWithSummaryHidden } from '../support.ts';

// Screens of the watchlist in three states and two sizes, with axe on each, and the tab order of
// Markets with the stars. Screenshots go to
// test-results/screens/watchlist/<state>-<viewport>.png.

const SCREENS = new URL('../../test-results/screens/watchlist/', import.meta.url).pathname;
const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 375, height: 812 },
} as const;

const KEY = 'mini-trading-app:watchlist:v1';
const PRICE = /^\$[\d,]+\.\d{2}$/;

async function seed(page: Page, symbols: string[]) {
  await page.addInitScript(
    ([key, value]) => {
      if (sessionStorage.getItem('test-seeded')) return;
      sessionStorage.setItem('test-seeded', '1');
      localStorage.setItem(key as string, value as string);
    },
    [KEY, JSON.stringify({ symbols })],
  );
}

const STATES: Record<string, (page: Page) => Promise<void>> = {
  async 'watchlist-view'(page) {
    await seed(page, ['AAPL', 'MSFT', 'NVDA']);
    await page.goto('/?view=watchlist');
    await expect(page.getByRole('tab', { name: /^Watchlist/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByText('3 stocks in your watchlist', { exact: true })).toBeVisible();
    await expect(connectionChip(page)).toHaveText('Live');
    await expect(page.locator('tbody tr[aria-rowindex], ul[aria-label="Stocks"] > li')).toHaveCount(
      3,
    );
    await expect(page.getByText(PRICE).first()).toBeVisible();
  },
  async 'watchlist-empty'(page) {
    await page.goto('/?view=watchlist');
    await expect(page.getByText('Your watchlist is empty')).toBeVisible();
    await expect(page.getByText('0 stocks in your watchlist', { exact: true })).toBeVisible();
    await expect(connectionChip(page)).toHaveText('Live');
  },
  async 'stock-starred'(page) {
    await page.goto('/stocks/AAPL');
    const star = page.getByRole('button', { name: 'Watch AAPL' });
    await expect(star).toBeVisible();
    await star.click();
    await expect(star).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('live-price')).toHaveText(PRICE);
    await expect(page.getByTestId('chart-card').locator('canvas').first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(connectionChip(page)).toHaveText('Live');
    // Move the pointer off the star, so no hover tint is in the shot.
    await page.mouse.move(0, 0);
  },
};

mkdirSync(SCREENS, { recursive: true });

for (const [viewportName, viewport] of Object.entries(VIEWPORTS)) {
  test.describe(`watchlist screens at ${viewport.width} x ${viewport.height}`, () => {
    test.use({ viewport, reducedMotion: 'reduce' });
    // On a phone the cards sit under the summary, off screen and without prices: fold it.
    if (viewportName === 'phone') test.beforeEach(({ page }) => startWithSummaryHidden(page));

    for (const [state, setup] of Object.entries(STATES)) {
      test(`@ui ${state}-${viewportName}: screenshot and axe`, async ({ page }, info) => {
        await setup(page);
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
      });
    }

    test(`@ui all-view-${viewportName}: axe on Markets in the All view`, async ({ page }) => {
      await page.goto('/');
      await expect(page.getByText(PRICE).first()).toBeVisible();
      await expect(connectionChip(page)).toHaveText('Live');
      const results = await new AxeBuilder({ page }).analyze();
      const blocking = results.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );
      expect(blocking.map((v) => `${v.impact} ${v.id}`)).toEqual([]);
    });
  });
}

test.describe('watchlist keyboard access at 1280 x 800', () => {
  test.use({ viewport: VIEWPORTS.desktop });

  test('@ui tab order: the selected view option, then the search box, and each star right after its row link, with outlines', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByText(PRICE).first()).toBeVisible();

    const stops: Array<{ label: string; outlined: boolean }> = [];
    // The summary's sector tiles and the other new controls come before the rows.
    for (let i = 0; i < 50; i++) {
      await page.keyboard.press('Tab');
      stops.push(
        await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el) return { label: 'none', outlined: false };
          const style = getComputedStyle(el);
          const outlined =
            (style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0) ||
            style.boxShadow !== 'none' ||
            // A row's link draws its focus ring on the box that covers the row.
            (getComputedStyle(el, '::after').outlineStyle !== 'none' &&
              Number.parseFloat(getComputedStyle(el, '::after').outlineWidth) > 0);
          const label =
            el.getAttribute('role') === 'tab'
              ? `view:${el.textContent?.trim()}:${el.getAttribute('aria-selected')}`
              : el.id === 'stock-search'
                ? 'search'
                : el.hasAttribute('data-watch-star')
                  ? `star:${el.getAttribute('aria-label')}`
                  : el.tagName === 'A'
                    ? `link:${el.getAttribute('href')}`
                    : (el.textContent?.trim() || el.tagName).slice(0, 30);
          return { label, outlined };
        }),
      );
      if (stops.filter((s) => s.label.startsWith('star:')).length >= 2) break;
    }
    const labels = stops.map((s) => s.label);
    const where = `tab order ${labels.join(' > ')}`;

    const view = labels.indexOf('view:All:true');
    const searchAt = labels.indexOf('search');
    expect(view, `selected view option in ${where}`).toBeGreaterThanOrEqual(0);
    expect(searchAt, `search in ${where}`).toBeGreaterThan(view);
    expect(
      labels.some((l) => l === 'view:Watchlist:false'),
      `only the selected option in ${where}`,
    ).toBe(false);
    expect(stops[view]?.outlined, 'the view option shows an outline').toBe(true);

    // Each star comes right after the link of its row.
    const stars = labels.flatMap((l, i) => (l.startsWith('star:') ? [i] : []));
    expect(stars.length, `stars in ${where}`).toBeGreaterThanOrEqual(2);
    for (const at of stars) {
      expect(labels[at - 1], `link before ${labels[at]} in ${where}`).toMatch(/^link:\/stocks\//);
      const symbol = labels[at]?.replace('star:Watch ', '');
      expect(labels[at - 1]).toBe(`link:/stocks/${symbol}`);
      expect(stops[at]?.outlined, `${labels[at]} shows an outline`).toBe(true);
      expect(stops[at - 1]?.outlined, `${labels[at - 1]} shows an outline`).toBe(true);
    }
  });
});

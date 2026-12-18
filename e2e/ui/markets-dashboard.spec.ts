import { mkdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { connectionChip, openSettings, settingsPanel, startWithSummaryHidden } from '../support.ts';

// The Markets dashboard (openspec/changes/markets-dashboard): screenshots at 1280 x 800 and
// 375 x 812 with the summary shown, hidden and the stream settings panel open, with axe on each
// (no serious or critical violation). Screenshots go to
// test-results/screens/markets-dashboard/<state>-<viewport>.png.

const SCREENS = new URL('../../test-results/screens/markets-dashboard/', import.meta.url).pathname;
const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 375, height: 812 },
} as const;

type Setup = (page: Page) => Promise<void>;

async function live(page: Page) {
  await page.goto('/');
  await expect(connectionChip(page)).toHaveText('Live');
  // On a phone the cards sit under the summary, off screen and not subscribed: rows, not prices.
  await expect(
    page.locator('tbody tr[aria-rowindex], ul[aria-label="Stocks"] > li').first(),
  ).toBeVisible();
}

const STATES: Record<string, Setup> = {
  async 'summary-shown'(page) {
    await live(page);
    await expect(page.getByRole('region', { name: 'Breadth' })).toContainText(/\d+% up/, {
      timeout: 10_000,
    });
    await expect(
      page.getByRole('region', { name: 'Most active' }).getByRole('listitem'),
    ).toHaveCount(3, {
      timeout: 10_000,
    });
  },
  async 'summary-hidden'(page) {
    await startWithSummaryHidden(page);
    await live(page);
    await expect(page.getByRole('button', { name: 'Show summary', exact: true })).toBeVisible();
  },
  async 'panel-open'(page) {
    await live(page);
    await openSettings(page);
    await expect(settingsPanel(page)).toBeVisible();
  },
};

mkdirSync(SCREENS, { recursive: true });

for (const [viewportName, viewport] of Object.entries(VIEWPORTS)) {
  test.describe(`markets dashboard at ${viewport.width} x ${viewport.height}`, () => {
    test.use({ viewport, reducedMotion: 'reduce' });

    for (const [state, setup] of Object.entries(STATES)) {
      test(`@ui ${state}-${viewportName}: screenshot, no sideways scroll, axe`, async ({
        page,
      }, info) => {
        await setup(page);
        await expect
          .poll(() => page.evaluate(() => document.getAnimations().length), { timeout: 15_000 })
          .toBe(0);
        await page.screenshot({ path: `${SCREENS}${state}-${viewportName}.png` });

        const widths = await page.evaluate(() => ({
          page: document.documentElement.scrollWidth,
          viewport: window.innerWidth,
        }));
        expect(widths.page, 'page width').toBeLessThanOrEqual(widths.viewport);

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
  });
}

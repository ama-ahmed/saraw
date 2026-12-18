import { mkdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { connectionChip, spyOnSocket, startWithSummaryHidden } from '../support.ts';

// The stock list with a price sort on (price-sort, task 4.1), at two sizes: a screenshot and axe,
// once the rows follow a `rank`. Screenshots go to test-results/screens/price-sort/.

const SCREENS = new URL('../../test-results/screens/price-sort/', import.meta.url).pathname;
const PRICE = /^\$[\d,]+\.\d{2}$/;
const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 375, height: 812 },
} as const;

mkdirSync(SCREENS, { recursive: true });

for (const [viewportName, viewport] of Object.entries(VIEWPORTS)) {
  test.describe(`price sort screen at ${viewport.width} x ${viewport.height}`, () => {
    test.use({ viewport, reducedMotion: 'reduce' });
    // On a phone the cards sit under the summary, off screen and without prices: fold it.
    if (viewportName === 'phone') test.beforeEach(({ page }) => startWithSummaryHidden(page));

    test(`@ui price-high-to-low-${viewportName}: screenshot and axe`, async ({ page }, info) => {
      const spy = await spyOnSocket(page);
      await page.goto('/');
      await expect(connectionChip(page)).toHaveText('Live');
      await expect(page.getByText(PRICE).first()).toBeVisible();

      if (viewportName === 'desktop') {
        const price = page.getByRole('columnheader', { name: 'Price', exact: true });
        await price.getByRole('button').click();
        await expect(price).toHaveAttribute('aria-sort', 'descending');
      } else {
        await page.getByRole('combobox', { name: 'Sort stocks' }).selectOption({
          label: 'Price, high to low',
        });
      }
      // A rank by price has reached the page, so the rows are in its order.
      await expect
        .poll(() => spy.receivedOfType('rank').filter((f) => f.by === 'price').length, {
          timeout: 5000,
        })
        .toBeGreaterThan(0);
      await expect
        .poll(() => page.evaluate(() => document.getAnimations().length), { timeout: 15_000 })
        .toBe(0);

      await page.screenshot({ path: `${SCREENS}price-high-to-low-${viewportName}.png` });

      const results = await new AxeBuilder({ page }).analyze();
      const blocking = results.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );
      const others = results.violations.filter(
        (v) => v.impact !== 'serious' && v.impact !== 'critical',
      );
      if (others.length > 0) {
        const list = others.map((v) => `${v.impact}: ${v.id} (${v.nodes.length})`).join('; ');
        console.log(`axe, price sort ${viewportName}, minor or moderate: ${list}`);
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
  });
}

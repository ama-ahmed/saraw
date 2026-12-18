import { mkdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  closeSettings,
  connectionChip,
  openSettings,
  readout,
  STOCKS_URL,
  settingsButton,
  settingsPanel,
} from '../support.ts';

// The Markets toolbar of openspec/changes/live-controls (market-controls: "Toolbar on a phone",
// "Desktop toolbar"): screenshots at 1280 x 800 and 375 x 812 in the live, paused, loading and
// error states, no horizontal scroll, touch targets of at least 40 px on the phone, accessible
// names, and axe with no serious or critical violation. The screenshots go to
// test-results/screens/live-controls/<state>-<viewport>.png.

const SCREENS = new URL('../../test-results/screens/live-controls/', import.meta.url).pathname;
const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 375, height: 812 },
} as const;
const chip = connectionChip;

type Setup = (page: Page) => Promise<() => void>;

const STATES: Record<string, Setup> = {
  async live(page) {
    await page.goto('/');
    // On a phone the cards are below the summary, off screen and not subscribed: no price yet.
    await expect(
      page.locator('tbody tr[aria-rowindex], ul[aria-label="Stocks"] > li').first(),
    ).toBeVisible();
    await expect(chip(page)).toHaveText('Live');
    // The readout and the gauge have values, so the shot shows the header at work.
    await expect(readout(page, 'fps')).toHaveText(/^[\d,]+$/, { timeout: 10_000 });
    await expect(page.getByRole('region', { name: 'Breadth' })).toContainText(/\d+% up/, {
      timeout: 10_000,
    });
    return () => {};
  },
  async paused(page) {
    await page.goto('/');
    await expect(
      page.locator('tbody tr[aria-rowindex], ul[aria-label="Stocks"] > li').first(),
    ).toBeVisible();
    await expect(chip(page)).toHaveText('Live');
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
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
    await expect(page.getByTestId('list-skeleton')).toBeVisible({ timeout: 15_000 });
    return open;
  },
  async error(page) {
    await page.route(STOCKS_URL, (route) => route.fulfill({ status: 500, body: '{}' }));
    await page.goto('/');
    await expect(page.getByText("Couldn't load the stock list")).toBeVisible({ timeout: 15_000 });
    return () => {};
  },
};

/** Every control of the toolbar, by the name a screen reader reads. */
function controls(page: Page, phone: boolean): Record<string, Locator> {
  const found: Record<string, Locator> = {
    'search box': page.getByRole('textbox', { name: 'Search stocks' }),
    Sector: page.getByRole('combobox', { name: 'Sector', exact: true }),
    'Stream settings': settingsButton(page),
    'Pause or Resume': page.getByRole('button', { name: /^(Pause|Resume)$/ }),
    'Hide summary': page.getByRole('button', { name: /^(Hide|Show) summary$/ }),
    'breadth gauge': page.getByRole('region', { name: 'Breadth' }),
  };
  return phone
    ? { ...found, 'sort select': page.getByRole('combobox', { name: 'Sort stocks' }) }
    : found;
}

mkdirSync(SCREENS, { recursive: true });

for (const [viewportName, viewport] of Object.entries(VIEWPORTS)) {
  const phone = viewportName === 'phone';
  test.describe(`toolbar screens at ${viewport.width} x ${viewport.height}`, () => {
    test.use({ viewport, reducedMotion: 'reduce' });

    for (const [state, setup] of Object.entries(STATES)) {
      test(`@ui toolbar ${state}-${viewportName}: screenshot, no sideways scroll, axe`, async ({
        page,
      }, info) => {
        const finish = await setup(page);
        await expect
          .poll(() => page.evaluate(() => document.getAnimations().length), { timeout: 15_000 })
          .toBe(0);
        await page.screenshot({ path: `${SCREENS}${state}-${viewportName}.png` });

        const widths = await page.evaluate(() => ({
          page: document.documentElement.scrollWidth,
          viewport: window.innerWidth,
        }));
        expect(widths.page, 'page width').toBeLessThanOrEqual(widths.viewport);

        // Every control is visible and has an accessible name.
        for (const [name, locator] of Object.entries(controls(page, phone))) {
          await expect(locator, `${name} is shown`).toBeVisible();
        }
        await expect(readout(page, 'fps')).toBeVisible();

        const results = await new AxeBuilder({ page }).analyze();
        const blocking = results.violations.filter(
          (v) => v.impact === 'serious' || v.impact === 'critical',
        );
        const others = results.violations.filter(
          (v) => v.impact !== 'serious' && v.impact !== 'critical',
        );
        if (others.length > 0) {
          const list = others.map((v) => `${v.impact}: ${v.id} (${v.nodes.length})`).join('; ');
          console.log(`axe, toolbar ${state} ${viewportName}, minor or moderate: ${list}`);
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

test.describe('toolbar touch targets and names at 375 x 812', () => {
  test.use({ viewport: VIEWPORTS.phone });

  test('@ui toolbar: every control takes taps over at least 40 px, and has an accessible name', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    const targets: Record<string, Locator> = {
      'search box': page.getByRole('textbox', { name: 'Search stocks' }),
      Sector: page.getByRole('combobox', { name: 'Sector', exact: true }),
      'Stream settings': settingsButton(page),
      'Pause or Resume': page.getByRole('button', { name: /^(Pause|Resume)$/ }),
      'Hide summary': page.getByRole('button', { name: 'Hide summary', exact: true }),
      'sort select': page.getByRole('combobox', { name: 'Sort stocks' }),
    };
    for (const [name, locator] of Object.entries(targets)) {
      await locator.scrollIntoViewIfNeeded();
      const box = await locator.boundingBox();
      expect(box, `${name} is on the page`).not.toBeNull();
      // The tap area is what answers a tap: probe above and below the center.
      const reach = await locator.evaluate((el) => {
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
      expect.soft(reach, `${name} tap area height`).toBeGreaterThanOrEqual(40);
    }
  });
});

test.describe('toolbar names at 1280 x 800', () => {
  test.use({ viewport: VIEWPORTS.desktop });

  test('@ui toolbar: every button and select has an accessible name', async ({ page }) => {
    await page.goto('/');
    await expect(chip(page)).toHaveText('Live');
    const unnamed = await page.evaluate(() => {
      const missing: string[] = [];
      for (const el of document.querySelectorAll('button, select, input, [role="button"]')) {
        const hidden = (el as HTMLElement).offsetParent === null;
        if (hidden) continue;
        const label =
          el.getAttribute('aria-label') ??
          el.getAttribute('aria-labelledby') ??
          el.textContent?.trim() ??
          '';
        const labelled = (el as HTMLInputElement).labels?.length ?? 0;
        if (!label && !labelled) missing.push(el.outerHTML.slice(0, 80));
      }
      return missing;
    });
    expect(unnamed).toEqual([]);
    // In the panel, the select and the two groups of options are named, so a screen reader says
    // what the options choose.
    await openSettings(page);
    await expect(settingsPanel(page)).toBeVisible();
    await expect(
      settingsPanel(page).getByRole('combobox', { name: 'Stocks', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('group', { name: 'Rows per tick' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Updates per second' })).toBeVisible();
    const unnamedInPanel = await settingsPanel(page).evaluate((panel) =>
      [...panel.querySelectorAll('button, select, input')]
        .filter(
          (el) =>
            !(
              el.getAttribute('aria-label') ||
              el.textContent?.trim() ||
              (el as HTMLSelectElement).labels?.length
            ),
        )
        .map((el) => el.outerHTML.slice(0, 80)),
    );
    expect(unnamedInPanel).toEqual([]);
    await closeSettings(page);
  });
});

/** The vertical center of a control, to tell which line it sits on. */
async function centerY(locator: Locator): Promise<number> {
  const box = await locator.boundingBox();
  expect(box, 'the control is on the page').not.toBeNull();
  return (box?.y ?? 0) + (box?.height ?? 0) / 2;
}

test.describe('header layout against docs/design.md', () => {
  test.describe('at 1280 x 800', () => {
    test.use({ viewport: VIEWPORTS.desktop });

    test('@ui header: Stream settings, Pause and Hide summary share the title row; the panel slides in at the right edge', async ({
      page,
    }) => {
      await page.goto('/');
      await expect(chip(page)).toHaveText('Live');
      const title = page.getByRole('heading', { level: 1, name: 'Markets' });
      const first = await centerY(title);
      for (const [name, locator] of [
        ['Stream settings', settingsButton(page)],
        ['Pause', page.getByRole('button', { name: /^(Pause|Resume)$/ })],
        ['Hide summary', page.getByRole('button', { name: 'Hide summary', exact: true })],
      ] as const) {
        expect(
          Math.abs((await centerY(locator)) - first),
          `${name} is on the title row`,
        ).toBeLessThan(40);
      }
      await openSettings(page);
      const box = await settingsPanel(page).boundingBox();
      expect(box, 'the panel has a box').not.toBeNull();
      expect(
        (box?.x ?? 0) + (box?.width ?? 0),
        'the right edge of the panel is the right edge of the window',
      ).toBeGreaterThanOrEqual(1278);
      expect(box?.width ?? 0, 'the panel is a side panel, not the whole window').toBeLessThan(500);
      const widths = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      }));
      expect(widths.page, 'no sideways scroll').toBeLessThanOrEqual(widths.viewport);
    });
  });

  test.describe('at 375 x 812', () => {
    test.use({ viewport: VIEWPORTS.phone });

    test('@ui header: nothing overflows, and the panel covers the screen width with taps of at least 40 px', async ({
      page,
    }) => {
      await page.goto('/');
      await expect(chip(page)).toHaveText('Live');
      const widths = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      }));
      expect(widths.page, 'no sideways scroll').toBeLessThanOrEqual(widths.viewport);
      for (const locator of Object.values(controls(page, true))) {
        const box = await locator.boundingBox();
        expect(box?.x ?? -1, 'left edge on screen').toBeGreaterThanOrEqual(0);
        expect((box?.x ?? 0) + (box?.width ?? 0), 'right edge on screen').toBeLessThanOrEqual(
          widths.viewport,
        );
      }

      await openSettings(page);
      const panel = await settingsPanel(page).boundingBox();
      expect(panel?.x ?? -1, 'the panel starts at the left edge').toBeLessThanOrEqual(1);
      expect(panel?.width ?? 0, 'the panel covers the width').toBeGreaterThanOrEqual(374);
      const options = settingsPanel(page).getByRole('group').getByRole('button');
      const total = await options.count();
      expect(total, 'options in the panel').toBeGreaterThanOrEqual(7);
      for (let i = 0; i < total; i++) {
        const box = await options.nth(i).boundingBox();
        expect.soft(box?.height ?? 0, `panel option ${i} height`).toBeGreaterThanOrEqual(40);
      }
      const select = await settingsPanel(page)
        .getByRole('combobox', { name: 'Stocks', exact: true })
        .boundingBox();
      expect.soft(select?.height ?? 0, 'Stocks select height').toBeGreaterThanOrEqual(40);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        'no sideways scroll with the panel open',
      ).toBeLessThanOrEqual(375);
    });

    test('@ui header: Resume has the solid accent fill with white text', async ({ page }) => {
      await page.goto('/');
      await expect(chip(page)).toHaveText('Live');
      await page.getByRole('button', { name: 'Pause', exact: true }).click();
      const resume = page.getByRole('button', { name: 'Resume', exact: true });
      await page.mouse.move(0, 0);
      const style = () =>
        resume.evaluate((el) => {
          const s = getComputedStyle(el);
          return { background: s.backgroundColor, color: s.color, opacity: s.opacity };
        });
      // Colors transition for a moment after the click: poll until they settle.
      await expect.poll(async () => (await style()).color).toBe('rgb(255, 255, 255)');
      const rest = await style();
      expect(rest.opacity).toBe('1');
      expect(rest.color).toBe('rgb(255, 255, 255)');
      expect(rest.background).not.toBe('rgba(0, 0, 0, 0)');
      await resume.hover();
      expect(await style()).toEqual(rest);
    });
  });
});

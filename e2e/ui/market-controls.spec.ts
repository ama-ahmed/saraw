import { mkdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { connectionChip, readout, STOCKS_URL } from '../support.ts';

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
const PRICE = /^\$[\d,]+\.\d{2}$/;
const chip = connectionChip;

type Setup = (page: Page) => Promise<() => void>;

const STATES: Record<string, Setup> = {
  async live(page) {
    await page.goto('/');
    await expect(page.getByText(PRICE).first()).toBeVisible();
    await expect(chip(page)).toHaveText('Live');
    // The readout and the pills have values, so the shot shows the toolbar at work.
    await expect(readout(page, 'fps')).toHaveText(/^[\d,]+$/, { timeout: 10_000 });
    await expect(page.locator('[data-slot="breadth-pills"]')).toContainText(/\d+ advancing/, {
      timeout: 10_000,
    });
    return () => {};
  },
  async paused(page) {
    await page.goto('/');
    await expect(page.getByText(PRICE).first()).toBeVisible();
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
    'Stocks select': page.getByRole('combobox', { name: 'Stocks', exact: true }),
    'Pause or Resume': page.getByRole('button', { name: /^(Pause|Resume)$/ }),
    'Rows per tick': page.getByRole('group', { name: 'Rows per tick' }),
    'Updates per second': page.getByRole('group', { name: 'Updates per second' }),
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
        await expect(page.locator('[data-slot="breadth-pills"]')).toBeVisible();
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
      'Stocks select': page.getByRole('combobox', { name: 'Stocks', exact: true }),
      'Pause or Resume': page.getByRole('button', { name: /^(Pause|Resume)$/ }),
      'sort select': page.getByRole('combobox', { name: 'Sort stocks' }),
    };
    for (const group of ['Rows per tick', 'Updates per second']) {
      const options = page.getByRole('group', { name: group }).getByRole('button');
      const total = await options.count();
      expect(total, `${group} options`).toBeGreaterThan(0);
      for (let i = 0; i < total; i++) targets[`${group} option ${i}`] = options.nth(i);
    }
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
    // The two groups of options are named, so a screen reader says what the options choose.
    await expect(page.getByRole('group', { name: 'Rows per tick' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Updates per second' })).toBeVisible();
  });
});

/** The vertical center of a control, to tell which line it sits on. */
async function centerY(locator: Locator): Promise<number> {
  const box = await locator.boundingBox();
  expect(box, 'the control is on the page').not.toBeNull();
  return (box?.y ?? 0) + (box?.height ?? 0) / 2;
}

test.describe('toolbar layout against docs/design.md', () => {
  test.describe('at 1280 x 800', () => {
    test.use({ viewport: VIEWPORTS.desktop });

    test('@ui toolbar: Updates per second sits below row 1, right-aligned', async ({ page }) => {
      await page.goto('/');
      await expect(chip(page)).toHaveText('Live');
      const search = page.getByRole('textbox', { name: 'Search stocks' });
      const pause = page.getByRole('button', { name: /^(Pause|Resume)$/ });
      const rows = page.getByRole('group', { name: 'Rows per tick' });
      const updates = page.getByRole('group', { name: 'Updates per second' });
      const first = await centerY(search);
      for (const [name, locator] of [
        ['Pause', pause],
        ['Rows per tick', rows],
      ] as const) {
        expect(
          Math.abs((await centerY(locator)) - first),
          `${name} is on the first row`,
        ).toBeLessThan(12);
      }
      expect(
        (await centerY(updates)) - first,
        'Updates per second is on a line below row 1',
      ).toBeGreaterThan(20);
      // The toolbar is the nearest ancestor that holds both the search box and the group.
      const toolbarRight = await search.evaluate((el, groupName) => {
        const group = [...document.querySelectorAll('[role="group"]')].find(
          (g) =>
            g.getAttribute('aria-labelledby') === 'tick-rate-label' || g.ariaLabel === groupName,
        );
        let node: HTMLElement | null = el.parentElement;
        while (node && !(group && node.contains(group))) node = node.parentElement;
        return node ? node.getBoundingClientRect().right : null;
      }, 'Updates per second');
      expect(toolbarRight, 'the toolbar is found').not.toBeNull();
      const box = await updates.boundingBox();
      const right = (box?.x ?? 0) + (box?.width ?? 0);
      expect(
        Math.abs(right - (toolbarRight ?? 0)),
        "right edge of Updates per second against the toolbar's",
      ).toBeLessThanOrEqual(2);
      const widths = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      }));
      expect(widths.page, 'no sideways scroll').toBeLessThanOrEqual(widths.viewport);
    });
  });

  test.describe('at 375 x 812', () => {
    test.use({ viewport: VIEWPORTS.phone });

    test('@ui toolbar: Pause and Rows per tick are on separate lines, nothing overflows', async ({
      page,
    }) => {
      await page.goto('/');
      await expect(chip(page)).toHaveText('Live');
      const pause = page.getByRole('button', { name: /^(Pause|Resume)$/ });
      const rows = page.getByRole('group', { name: 'Rows per tick' });
      const pauseBox = await pause.boundingBox();
      const rowsBox = await rows.boundingBox();
      expect(pauseBox, 'Pause is on the page').not.toBeNull();
      expect(rowsBox, 'Rows per tick is on the page').not.toBeNull();
      expect(
        (rowsBox?.y ?? 0) - ((pauseBox?.y ?? 0) + (pauseBox?.height ?? 0)),
        'Rows per tick starts below the bottom of Pause',
      ).toBeGreaterThanOrEqual(0);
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
    });

    test('@ui toolbar: Resume has the solid accent fill with white text', async ({ page }) => {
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

import { expect, type Page, test } from '@playwright/test';
import {
  connectionChip,
  type ReceivedFrame,
  type SocketSpy,
  spyOnSocket,
  startWithSummaryHidden,
} from './support.ts';

// Browser scenarios of openspec/changes/price-sort/specs/stock-list, requirement "Sort": sort by
// Price on desktop, by Change % on a phone, and the order held while paused. They run against
// the real server on 8180 (default list of 151) and the dev server on 5180. The spy records each
// `rank` that reaches the page, so the rows are compared with the exact order the page was given.
// Live data is waited for with polls; the only wait is the window in which the order must NOT
// change (`expectQuiet`).

const PRICE = /^\$[\d,]+\.\d{2}$/;
const LIST_SIZE = 151;
const FOLLOW_MS = 2000;

const chip = connectionChip;
const rows = (page: Page) => page.locator('tbody tr[aria-rowindex], ul[aria-label="Stocks"] > li');
const pauseButton = (page: Page) => page.getByRole('button', { name: 'Pause', exact: true });
const resumeButton = (page: Page) => page.getByRole('button', { name: 'Resume', exact: true });
const header = (page: Page, name: string) => page.getByRole('columnheader', { name, exact: true });

/** The symbols of the first `n` rendered rows (table rows or phone cards), in page order. */
async function symbolsOfRows(page: Page, n: number): Promise<string[]> {
  const all = await page.evaluate(() =>
    [...document.querySelectorAll('tbody tr[aria-rowindex], ul[aria-label="Stocks"] > li')].map(
      (row) => row.querySelector('span.truncate')?.textContent ?? '',
    ),
  );
  return all.slice(0, n);
}

/** The prices the first `n` table rows show, as numbers (NaN for a row without a price yet). */
async function pricesOfRows(page: Page, n: number): Promise<number[]> {
  const texts = await page.evaluate(() =>
    [...document.querySelectorAll('tbody tr[aria-rowindex]')].map(
      (row) => row.querySelectorAll('td')[2]?.textContent?.trim() ?? '',
    ),
  );
  return texts
    .slice(0, n)
    .map((t) => (/^\$[\d,]+\.\d{2}$/.test(t) ? Number(t.slice(1).replace(/,/g, '')) : Number.NaN));
}

/** The latest `rank` by `by` over the default list that reached the page, if any. */
function latestRank(spy: SocketSpy, by: string): ReceivedFrame | undefined {
  return spy
    .receivedOfType('rank')
    .filter((f) => f.by === by && f.count === LIST_SIZE)
    .at(-1);
}

/** The first `n` symbols of the latest rank by `by`, high to low or low to high. */
function rankHead(spy: SocketSpy, by: string, direction: 'asc' | 'desc', n: number) {
  const symbols = latestRank(spy, by)?.rankSymbols ?? [];
  return (direction === 'desc' ? [...symbols].reverse() : symbols).slice(0, n);
}

/**
 * Polls until the first `n` rows are the first `n` symbols of the latest rank by `by`. A rank
 * can reach the page between the two reads, so a miss is read again.
 */
async function expectRowsFollowRank(
  page: Page,
  spy: SocketSpy,
  by: string,
  direction: 'asc' | 'desc',
  n: number,
  timeout = FOLLOW_MS,
) {
  await expect
    .poll(
      async () => {
        const wanted = rankHead(spy, by, direction, n);
        if (wanted.length < n) return `no rank by ${by} yet`;
        const shown = await symbolsOfRows(page, n);
        return shown.join(' ') === wanted.join(' ') ? 'follows' : `rows ${shown} rank ${wanted}`;
      },
      { timeout, intervals: [100] },
    )
    .toBe('follows');
}

/** Neighbouring rows whose shown prices are out of the order (NaN pairs count as out). */
function outOfOrder(prices: number[], direction: 'asc' | 'desc'): number {
  let count = 0;
  for (let i = 1; i < prices.length; i++) {
    const a = prices[i - 1] as number;
    const b = prices[i] as number;
    const ok = direction === 'desc' ? a >= b : a <= b;
    if (!ok) count++;
  }
  return count;
}

/** Checks `violations()` stays 0 for `ms`, looking every 100 ms. For things that must not happen. */
async function expectQuiet(violations: () => number | Promise<number>, ms: number, what: string) {
  const end = Date.now() + ms;
  do {
    expect(await violations(), what).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 100));
  } while (Date.now() < end);
}

async function openLive(page: Page) {
  await page.goto('/');
  await expect(chip(page)).toHaveText('Live');
  await expect(rows(page).first()).toBeVisible();
  await expect(page.getByText(PRICE).first()).toBeVisible();
}

// ---------------------------------------------------------------------------------------------

test.describe('Sort by a live value', () => {
  test('Price columns: Price, Change and Change % headers are buttons without aria-sort', async ({
    page,
  }) => {
    await openLive(page);
    for (const name of ['Price', 'Change', 'Change %']) {
      await expect(header(page, name).getByRole('button')).toHaveCount(1);
      await expect(header(page, name)).not.toHaveAttribute('aria-sort', /.*/);
    }
  });

  test('Sort by volume: the Volume header sorts through the rank by volume, high to low first', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    await openLive(page);

    await header(page, 'Volume').getByRole('button').click();
    await expect(header(page, 'Volume')).toHaveAttribute('aria-sort', 'descending');
    await expect
      .poll(() =>
        spy
          .framesOfType('config')
          .some((f) => f.message.rankBy === 'volume' && f.message.rankCount === LIST_SIZE),
      )
      .toBe(true);
    await expectRowsFollowRank(page, spy, 'volume', 'desc', 10);

    await header(page, 'Volume').getByRole('button').click();
    await expect(header(page, 'Volume')).toHaveAttribute('aria-sort', 'ascending');
    await expectRowsFollowRank(page, spy, 'volume', 'asc', 10);
  });

  test('Sort by price: high to low within 2 s of the press, then low to high', async ({ page }) => {
    const spy = await spyOnSocket(page);
    await openLive(page);

    await header(page, 'Price').getByRole('button').click();
    await expect(header(page, 'Price')).toHaveAttribute('aria-sort', 'descending');
    await expect(header(page, 'Symbol')).not.toHaveAttribute('aria-sort', /.*/);
    // The page asks the server for a rank by price over the list it shows.
    await expect
      .poll(() =>
        spy
          .framesOfType('config')
          .some((f) => f.message.rankBy === 'price' && f.message.rankCount === LIST_SIZE),
      )
      .toBe(true);
    await expectRowsFollowRank(page, spy, 'price', 'desc', 10);
    // The prices shown agree: high to low, allowing one neighbouring pair that moved since the rank.
    await expect
      .poll(async () => outOfOrder(await pricesOfRows(page, 10), 'desc'), { timeout: FOLLOW_MS })
      .toBeLessThanOrEqual(1);

    await header(page, 'Price').getByRole('button').click();
    await expect(header(page, 'Price')).toHaveAttribute('aria-sort', 'ascending');
    await expectRowsFollowRank(page, spy, 'price', 'asc', 10);
    await expect
      .poll(async () => outOfOrder(await pricesOfRows(page, 10), 'asc'), { timeout: FOLLOW_MS })
      .toBeLessThanOrEqual(1);
  });

  test('Order held while paused: the rows keep their order for 3 s and no rank arrives', async ({
    page,
  }) => {
    const spy = await spyOnSocket(page);
    await openLive(page);
    await header(page, 'Price').getByRole('button').click();
    await expectRowsFollowRank(page, spy, 'price', 'desc', 10);

    await pauseButton(page).click();
    await expect(resumeButton(page)).toBeVisible();
    await expect
      .poll(() => spy.framesOfType('config').some((f) => f.message.paused === true))
      .toBe(true);
    // A rank already on its way may still arrive: wait until the server has had the config.
    const sentAt = spy
      .framesOfType('config')
      .filter((f) => f.message.paused === true)
      .at(-1)?.at as number;
    const handled = sentAt + 400;
    await expect.poll(() => Date.now() >= handled, { intervals: [50] }).toBe(true);

    const held = await symbolsOfRows(page, 10);
    expect(held).toHaveLength(10);
    await expectQuiet(
      async () =>
        spy.receivedOfType('rank', handled).length +
        ((await symbolsOfRows(page, 10)).join(' ') === held.join(' ') ? 0 : 1),
      3000,
      'rank messages or a changed row order while paused',
    );
    await expect(header(page, 'Price')).toHaveAttribute('aria-sort', 'descending');
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test('Price sort on a phone: "Change %, high to low" makes the cards follow the rank, reversed', async ({
      page,
    }) => {
      const spy = await spyOnSocket(page);
      await startWithSummaryHidden(page);
      await openLive(page);
      await page.getByRole('combobox', { name: 'Sort stocks' }).selectOption({
        label: 'Change %, high to low',
      });
      await expect
        .poll(() =>
          spy
            .framesOfType('config')
            .some((f) => f.message.rankBy === 'changePercent' && f.message.rankCount === LIST_SIZE),
        )
        .toBe(true);
      await expectRowsFollowRank(page, spy, 'changePercent', 'desc', 8);
    });
  });
});

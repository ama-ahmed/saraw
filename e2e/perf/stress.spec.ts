import { expect, type Page, test } from '@playwright/test';
import {
  chooseStocks,
  closeSettings,
  connectionChip,
  listScrollTop,
  openSettings,
  readoutNumber,
  rowsOption,
  tickOption,
} from '../support.ts';

// Design decision 10 of live-controls: `/?stocks=20000` at 60 updates per second and 50 % rows
// per tick on the production build (port 5181), 5 s still then 5 s scrolling; the 5,000 case
// stays for comparison; and the longest frame of a 151 to 20,000 switch under load.
// Headless Chromium is a proxy for the real target (110+ FPS on a 120 Hz Mac, checked by hand).

const STILL_MS = 5000;
const SCROLL_MS = 5000;
const SCROLL_PX_PER_S = 2000;
const P95_LIMIT_MS = 8;
const LONG_FRAME_LIMIT_MS = 50;
const MIN_MESSAGES_PER_S = 50;
const SWITCH_LONG_FRAME_LIMIT_MS = 200;

interface Measurement {
  work: number[];
  longFrames: number[];
  elapsedMs: number;
}

/** 60 updates per second and 50 % rows per tick, whatever the list size. */
async function chooseStressSettings(page: Page) {
  // Both options live in the Stream settings panel; it closes again so the table is reachable.
  await openSettings(page);
  const rate = tickOption(page, 60);
  await rate.click();
  await expect(rate).toHaveAttribute('aria-pressed', 'true');
  const rows = rowsOption(page, 50);
  await rows.click();
  await expect(rows).toHaveAttribute('aria-pressed', 'true');
  await closeSettings(page);
}

/**
 * Presses the Price header (high to low) and waits until a `rank` by price over the whole list
 * has arrived (price-sort, task 4.2), so the rows follow the server's order during the run.
 */
async function sortByPrice(page: Page, ranks: () => number) {
  const price = page.getByRole('columnheader', { name: 'Price', exact: true });
  await price.getByRole('button').click();
  await expect(price).toHaveAttribute('aria-sort', 'descending');
  const before = ranks();
  await expect.poll(ranks, { timeout: 5000 }).toBeGreaterThan(before);
}

async function stressRun(page: Page, stocks: number, options: { priceSort?: boolean } = {}) {
  {
    let received = 0;
    let ranks = 0;
    page.on('websocket', (socket) => {
      socket.on('framereceived', ({ payload }) => {
        received++;
        if (
          typeof payload === 'string' &&
          payload.startsWith('{"type":"rank"') &&
          payload.includes('"by":"price"') &&
          payload.includes(`"count":${stocks}`)
        ) {
          ranks++;
        }
      });
    });

    await page.goto(`/?stocks=${stocks}`);
    await expect(
      page.getByText(`${stocks.toLocaleString('en-US')} stocks`, { exact: true }),
    ).toBeVisible({
      timeout: 30_000,
    });
    await expect(connectionChip(page)).toHaveText('Live');
    await chooseStressSettings(page);
    await expect(page.getByRole('cell', { name: /^\$[\d,]+\.\d{2}$/ }).first()).toBeVisible();
    if (options.priceSort) await sortByPrice(page, () => ranks);

    // Prices keep arriving at the new rate before the measurement starts.
    const before = received;
    await expect.poll(() => received - before, { timeout: 10_000 }).toBeGreaterThan(30);

    const receivedAtStart = received;
    const ranksAtStart = ranks;
    const measured = await page.evaluate(
      ({ stillMs, scrollMs, pxPerSecond }) =>
        new Promise<Measurement>((resolve) => {
          const work: number[] = [];
          const longFrames: number[] = [];
          const observer = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) longFrames.push(entry.duration);
          });
          try {
            observer.observe({ type: 'long-animation-frame', buffered: false });
          } catch {
            throw new Error('long-animation-frame is not supported by this browser');
          }

          const channel = new MessageChannel();
          let frameStart = 0;
          channel.port1.onmessage = () => {
            work.push(performance.now() - frameStart);
          };

          const startedAt = performance.now();
          let last = startedAt;
          const frame = (timestamp: number) => {
            const elapsed = performance.now() - startedAt;
            if (elapsed >= stillMs + scrollMs) {
              // Let the last message arrive before reading the result.
              setTimeout(() => {
                observer.disconnect();
                resolve({ work, longFrames, elapsedMs: elapsed });
              }, 50);
              return;
            }
            frameStart = timestamp;
            channel.port2.postMessage(0);
            if (elapsed >= stillMs) {
              // On desktop the table box scrolls, not the page.
              document
                .querySelector('section[aria-label="Stock list"]')
                ?.scrollBy(0, (pxPerSecond * (timestamp - last)) / 1000);
            }
            last = timestamp;
            requestAnimationFrame(frame);
          };
          requestAnimationFrame((timestamp) => {
            last = timestamp;
            frame(timestamp);
          });
        }),
      { stillMs: STILL_MS, scrollMs: SCROLL_MS, pxPerSecond: SCROLL_PX_PER_S },
    );
    const messages = received - receivedAtStart;
    const ranksDuringRun = ranks - ranksAtStart;

    const sorted = [...measured.work].sort((a, b) => a - b);
    const at = (p: number) =>
      sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
    const p50 = at(0.5);
    const p95 = at(0.95);
    const max = sorted.at(-1) ?? 0;
    const longMax = Math.max(0, ...measured.longFrames);
    const perSecond = messages / (measured.elapsedMs / 1000);
    const scrolled = await listScrollTop(page);

    // The readout's own count of cells updated per second, read after the run.
    await expect.poll(() => readoutNumber(page, 'cells/s'), { timeout: 5000 }).toBeGreaterThan(0);
    const cells = await readoutNumber(page, 'cells/s');

    const report =
      `stress run, ${stocks.toLocaleString('en-US')} stocks${options.priceSort ? ', price sort' : ''} (${measured.work.length} frames over ${(measured.elapsedMs / 1000).toFixed(1)} s, scrolled ${Math.round(scrolled)} px): ` +
      `frame work p50 ${p50.toFixed(2)} ms, p95 ${p95.toFixed(2)} ms, max ${max.toFixed(2)} ms; ` +
      `long animation frames ${measured.longFrames.length} (max ${longMax.toFixed(1)} ms); ` +
      `${perSecond.toFixed(0)} messages/s; readout cells/s ${cells}`;
    console.log(report);
    test.info().annotations.push({ type: 'perf', description: report });

    expect(scrolled, 'the table really scrolled').toBeGreaterThan(SCROLL_PX_PER_S * 2);
    expect(measured.work.length, 'enough frames were measured').toBeGreaterThan(100);
    expect(perSecond, 'messages received per second').toBeGreaterThanOrEqual(MIN_MESSAGES_PER_S);
    expect(p95, 'p95 of frame work (ms)').toBeLessThan(P95_LIMIT_MS);
    expect(longMax, 'longest long animation frame (ms)').toBeLessThanOrEqual(LONG_FRAME_LIMIT_MS);
    if (options.priceSort) {
      // About one rank a second reached the page while it was measured (10 s).
      expect(ranksDuringRun, 'rank messages by price during the run').toBeGreaterThanOrEqual(8);
    }
  }
}

test.describe('stress run', () => {
  test.setTimeout(120_000);

  test('@perf 20,000 stocks at 60 updates/s and 50% rows per tick: frame work, long frames and message rate', async ({
    page,
  }) => {
    await stressRun(page, 20_000);
  });

  test('@perf 5,000 stocks at 60 updates/s and 50% rows per tick (for comparison)', async ({
    page,
  }) => {
    await stressRun(page, 5_000);
  });

  test('@perf 5,000 stocks sorted by price at 60 updates/s and 50% rows per tick: frame work and long frames', async ({
    page,
  }) => {
    await stressRun(page, 5_000, { priceSort: true });
  });

  test('@perf switching from 151 to 20,000 stocks under load: no long frame over 200 ms', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByText('151 stocks', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(connectionChip(page)).toHaveText('Live');
    await chooseStressSettings(page);
    await expect(page.getByRole('cell', { name: /^\$[\d,]+\.\d{2}$/ }).first()).toBeVisible();

    await page.evaluate(() => {
      const frames: number[] = [];
      (window as unknown as { __loaf: number[] }).__loaf = frames;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) frames.push(entry.duration);
      }).observe({ type: 'long-animation-frame', buffered: false });
    });

    await chooseStocks(page, '20000');
    await expect(page.getByText('20,000 stocks', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('table', { name: 'Stocks' })).toHaveAttribute(
      'aria-rowcount',
      '20001',
    );
    await expect(page.getByRole('cell', { name: /^\$[\d,]+\.\d{2}$/ }).first()).toBeVisible();
    // The frames of the first second after the list showed are part of the switch.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          let frames = 0;
          const tick = () => (++frames >= 60 ? resolve() : requestAnimationFrame(tick));
          requestAnimationFrame(tick);
        }),
    );
    const long = await page.evaluate(() => (window as unknown as { __loaf: number[] }).__loaf);
    const longest = Math.max(0, ...long);
    const report = `switch 151 -> 20,000 under load: ${long.length} long animation frames, longest ${longest.toFixed(1)} ms (limit ${SWITCH_LONG_FRAME_LIMIT_MS} ms)`;
    console.log(report);
    test.info().annotations.push({ type: 'perf', description: report });
    expect(longest, 'longest long animation frame of the switch (ms)').toBeLessThanOrEqual(
      SWITCH_LONG_FRAME_LIMIT_MS,
    );
  });
});

import { expect, test } from '@playwright/test';
import { connectionChip } from '../support.ts';

// Design decision 13: 5,000 stocks at 60 updates per second on the production build (port 5181,
// served against the server with STOCK_COUNT=5000), 5 s still then 5 s scrolling.
// Headless Chromium is a proxy for the real target (110+ FPS on a 120 Hz Mac, checked by hand).

const STILL_MS = 5000;
const SCROLL_MS = 5000;
const SCROLL_PX_PER_S = 2000;
const P95_LIMIT_MS = 8;
const LONG_FRAME_LIMIT_MS = 50;
const MIN_MESSAGES_PER_S = 50;

interface Measurement {
  work: number[];
  longFrames: number[];
  elapsedMs: number;
}

test.describe('stress run', () => {
  test.setTimeout(120_000);

  test('@perf 5,000 stocks at 60 updates/s: frame work, long frames and message rate', async ({
    page,
  }) => {
    let received = 0;
    page.on('websocket', (socket) => {
      socket.on('framereceived', () => {
        received++;
      });
    });

    await page.goto('/');
    await expect(page.getByText('5,000 stocks', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(connectionChip(page)).toHaveText('Live');
    await page
      .getByRole('group', { name: 'Updates per second' })
      .getByRole('button', { name: '60', exact: true })
      .click();
    await expect(
      page
        .getByRole('group', { name: 'Updates per second' })
        .getByRole('button', { name: '60', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('cell', { name: /^\$[\d,]+\.\d{2}$/ }).first()).toBeVisible();

    // Prices keep arriving at the new rate before the measurement starts.
    const before = received;
    await expect.poll(() => received - before, { timeout: 10_000 }).toBeGreaterThan(30);

    const receivedAtStart = received;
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
              window.scrollBy(0, (pxPerSecond * (timestamp - last)) / 1000);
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

    const sorted = [...measured.work].sort((a, b) => a - b);
    const at = (p: number) =>
      sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
    const p50 = at(0.5);
    const p95 = at(0.95);
    const max = sorted.at(-1) ?? 0;
    const longMax = Math.max(0, ...measured.longFrames);
    const perSecond = messages / (measured.elapsedMs / 1000);
    const scrolled = await page.evaluate(() => window.scrollY);

    // The stats panel's own count of rows updated per second, read after the run.
    await page.getByRole('button', { name: 'Stats', exact: true }).click();
    const rowsValue = page
      .getByRole('region', { name: 'Live statistics' })
      .locator('div')
      .filter({ has: page.getByText('rows updated/s', { exact: true }) })
      .locator('dd');
    await expect
      .poll(async () => Number((await rowsValue.innerText()).replace(/,/g, '')), { timeout: 5000 })
      .toBeGreaterThan(0);
    const rowsUpdated = (await rowsValue.innerText()).trim();

    const report =
      `stress run (${measured.work.length} frames over ${(measured.elapsedMs / 1000).toFixed(1)} s, scrolled ${Math.round(scrolled)} px): ` +
      `frame work p50 ${p50.toFixed(2)} ms, p95 ${p95.toFixed(2)} ms, max ${max.toFixed(2)} ms; ` +
      `long animation frames ${measured.longFrames.length} (max ${longMax.toFixed(1)} ms); ` +
      `${perSecond.toFixed(0)} messages/s; stats panel rows updated/s ${rowsUpdated}`;
    console.log(report);
    test.info().annotations.push({ type: 'perf', description: report });

    expect(scrolled, 'the page really scrolled').toBeGreaterThan(SCROLL_PX_PER_S * 2);
    expect(measured.work.length, 'enough frames were measured').toBeGreaterThan(100);
    expect(perSecond, 'messages received per second').toBeGreaterThanOrEqual(MIN_MESSAGES_PER_S);
    expect(p95, 'p95 of frame work (ms)').toBeLessThan(P95_LIMIT_MS);
    expect(longMax, 'longest long animation frame (ms)').toBeLessThanOrEqual(LONG_FRAME_LIMIT_MS);
  });
});

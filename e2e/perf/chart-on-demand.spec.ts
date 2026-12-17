import { expect, test } from '@playwright/test';
import { connectionChip } from '../support.ts';
import { chartFiles } from './dist.ts';

// "The chart loads on demand": on the production build, Markets never requests the file holding
// the chart library, and opening a stock page from the list requests it and draws the chart.
// The preview server (port 5181) builds `apps/web` before it starts and talks to the stress API.

const PRICE = /^\$[\d,]+\.\d{2}$/;

test('@perf Markets never requests the chart, and a stock page from the list does', async ({
  page,
}) => {
  const { own } = chartFiles();
  const names = own.map((file) => file.split('/').pop() as string);
  const requested: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (names.some((name) => path.endsWith(name))) requested.push(path);
  });

  await page.goto('/');
  const list = page.locator('tbody tr[aria-rowindex]');
  await expect(list.first()).toBeVisible();
  await expect(page.getByRole('cell', { name: PRICE }).first()).toBeVisible();
  await expect(connectionChip(page)).toHaveText('Live');
  // Everything Markets loads has loaded once its prices are on screen; nothing of the chart.
  expect(requested, `chart files requested on Markets: ${requested.join(', ')}`).toEqual([]);

  await page.getByRole('textbox', { name: 'Search stocks' }).fill('AAPL');
  await page.getByRole('link', { name: /^AAPL\b/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Apple Inc.');
  await expect(page.getByTestId('chart-card').locator('canvas').first()).toBeVisible({
    timeout: 15_000,
  });
  expect(requested.some((path) => path.endsWith(names[0] as string))).toBe(true);
});

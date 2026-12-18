import { expect, type Page, test } from '@playwright/test';
import {
  API,
  commandOf,
  OTHER_WEB,
  type Running,
  startServer,
  stopServer,
  WEB,
} from './deployment.ts';

// Scenarios of openspec/changes/hardening/specs/deployment that need two origins and the built
// apps: the server runs as `node apps/server/dist/index.js` on 8280 with `CORS_ORIGIN` set to
// the web app's origin, and the web app, built with `VITE_API_URL` set to that server, is served
// as plain files from 5280 (and from 5281, an origin the server does not allow) with no proxy.
// Every wait is a poll for a condition.

const PRICE = /^\$[\d,]+\.\d{2}$/;

const chip = (page: Page) => page.locator('[role="status"]:not([data-announcer])');
const rows = (page: Page) => page.locator('tbody tr[aria-rowindex], ul[aria-label="Stocks"] > li');

/** What the page sent, grouped by where it went. */
function watchRequests(page: Page) {
  const requests: string[] = [];
  const sockets: string[] = [];
  const responses: Array<{ url: string; allowOrigin: string | undefined }> = [];
  page.on('request', (request) => requests.push(request.url()));
  page.on('websocket', (socket) => sockets.push(socket.url()));
  page.on('response', async (response) => {
    const headers = await response.allHeaders().catch(() => ({}) as Record<string, string>);
    responses.push({ url: response.url(), allowOrigin: headers['access-control-allow-origin'] });
  });
  return { requests, sockets, responses };
}

test.describe.configure({ mode: 'serial' });

let server: Running | undefined;
test.beforeEach(async () => {
  server = await startServer();
});
test.afterEach(async () => {
  await stopServer(server);
  server = undefined;
});

test.describe('Build and start', () => {
  test('GET /health answers 200 {"status":"ok"} and the process is node on the build output', async ({
    request,
  }) => {
    const response = await request.get(`${API}/health`);
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });

    const command = commandOf(server?.child.pid as number);
    expect(command).toMatch(/\bnode\b/);
    expect(command).toContain('apps/server/dist/index.js');
    expect(command).not.toMatch(/tsx|ts-node|\.ts\b/);
  });
});

test.describe('The apps work on separate origins', () => {
  test('Markets across origins: the list, Live, a price that changes, and every request to 8280', async ({
    page,
  }) => {
    const seen = watchRequests(page);
    await page.goto(`${WEB}/`);
    await expect(rows(page).first()).toBeVisible();
    await expect(chip(page)).toHaveText('Live');
    const firstPrice = page.getByText(PRICE).first();
    await expect(firstPrice).toBeVisible();
    const snapshot = () =>
      page
        .getByText(PRICE)
        .allTextContents()
        .then((all) => all.join('|'));
    const before = await snapshot();
    await expect.poll(snapshot, { timeout: 15_000 }).not.toBe(before);

    // The list and the prices came from 8280; nothing went to the page's own origin.
    expect(seen.requests.some((url) => url === `${API}/api/stocks?count=151`)).toBe(true);
    expect(seen.sockets.length).toBeGreaterThan(0);
    for (const url of seen.sockets) expect(url).toMatch(/^ws:\/\/127\.0\.0\.1:8280\/ws\?v=1$/);
    const own = seen.requests.filter((url) => {
      const { origin, pathname } = new URL(url);
      return origin === WEB && /^\/(api|ws)(\/|$)/.test(pathname);
    });
    expect(own).toEqual([]);
    const list = seen.responses.find((r) => r.url === `${API}/api/stocks?count=151`);
    expect(list?.allowOrigin).toBe(WEB);
  });

  test('Deep link across origins: /stocks/AAPL?range=1W shows AAPL with the 1W chart', async ({
    page,
  }) => {
    await page.goto(`${WEB}/stocks/AAPL?range=1W`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Apple Inc.');
    await expect(page.getByText('AAPL', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('tab', { name: '1W', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByTestId('chart-card').locator('canvas').first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.locator('figcaption')).toContainText('over the past week');
  });

  test('Origin not allowed: 5281 shows "Couldn\'t load the stock list" with "Try again"', async ({
    page,
  }) => {
    await page.goto(`${OTHER_WEB}/`);
    await expect(page.getByText("Couldn't load the stock list")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  });
});

test.describe('Graceful shutdown', () => {
  test('The web app moves to the next server run: Reconnecting, then Live, prices move, no reload', async ({
    page,
  }) => {
    await page.goto(`${WEB}/`);
    await expect(rows(page).first()).toBeVisible();
    await expect(chip(page)).toHaveText('Live');
    await expect(page.getByText(PRICE).first()).toBeVisible();
    // A mark on the window: a reload would lose it.
    await page.evaluate(() => {
      (window as unknown as { __noReload: boolean }).__noReload = true;
    });

    const running = server as Running;
    running.child.kill('SIGTERM');
    expect(await running.exited).toBe(0);
    await expect(chip(page)).toHaveText('Reconnecting', { timeout: 15_000 });

    server = await startServer();
    await expect(chip(page)).toHaveText('Live', { timeout: 30_000 });
    const snapshot = () =>
      page
        .getByText(PRICE)
        .allTextContents()
        .then((all) => all.join('|'));
    const before = await snapshot();
    await expect.poll(snapshot, { timeout: 15_000 }).not.toBe(before);
    expect(
      await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload),
    ).toBe(true);
  });
});

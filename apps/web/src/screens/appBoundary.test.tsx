// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App.tsx';
import { setRenderProbe } from '@/lib/renderProbe.ts';
import { FakeSocket } from '@/market/fakeSocket.ts';
import { navigateTo, resetRouting } from '@/routing/entries.ts';
import { fake } from '@/testing/fakeCharts.ts';
import { createHarness, type Harness, jsonResponse, waitFor } from '@/testing/harness.tsx';
import { summaryResponse } from '@/testing/summaryMock.ts';

vi.mock('lightweight-charts', async () => (await import('@/testing/fakeCharts.ts')).fakeLib);

// The star sits in the stock page's title row: when `starFails` is set it throws while rendering.
const flags = vi.hoisted(() => ({ starFails: false, fallbackRenders: 0 }));

// The fallback draws this link, so its render count is the fallback's render count.
vi.mock('@/routing/GoToMarkets.tsx', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/routing/GoToMarkets.tsx')>();
  return {
    ...real,
    GoToMarkets: (props: object) => {
      flags.fallbackRenders += 1;
      return (real.GoToMarkets as (p: object) => unknown)(props);
    },
  };
});
vi.mock('@/watchlist/WatchStar.tsx', () => ({
  WatchStar: () => {
    if (flags.starFails) throw new Error('title row failed');
    return null;
  },
}));

const stocks = [
  { symbol: 'AAPL', name: 'Apple Inc.', sector: 'Technology' },
  { symbol: 'MSFT', name: 'Microsoft Corporation', sector: 'Technology' },
];

let h: Harness;
const text = () => h.container.textContent ?? '';
const all = (selector: string) => [...h.container.querySelectorAll(selector)];
const button = (name: string) =>
  all('button').find((b) => b.textContent?.trim() === name) as HTMLButtonElement | undefined;
const link = (name: string) =>
  all('a').find((a) => a.textContent?.trim() === name) as HTMLAnchorElement | undefined;

async function open(path: string) {
  window.history.replaceState(null, '', path);
  await h.render(<App />);
  act(() => FakeSocket.last.hello());
}

beforeEach(() => {
  flags.starFails = false;
  flags.fallbackRenders = 0;
  fake.reset();
  resetRouting();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      const summary = summaryResponse(String(input), stocks);
      if (summary) return summary;
      if (/\/history/.test(String(input))) return jsonResponse({ code: 'internal_error' }, 500);
      return jsonResponse({ stocks });
    }),
  );
  h = createHarness();
});

afterEach(() => {
  setRenderProbe(null);
  h.cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetRouting();
});

describe('A screen that fails to render shows an error, not a blank page', () => {
  async function failedStockPage() {
    flags.starFails = true;
    await open('/stocks/AAPL');
    await waitFor(() => expect(text()).toContain('Something went wrong'));
  }

  it('shows the heading, both actions and the title, and keeps the socket open', async () => {
    await failedStockPage();
    expect(h.container.querySelector('h1')?.textContent).toBe('Something went wrong');
    expect(text()).toContain("This screen couldn't be shown.");
    expect(button('Reload page')).toBeDefined();
    expect(link('Go to Markets')).toBeDefined();
    expect(document.title).toBe('Something went wrong – Mini Trading App');
    expect(FakeSocket.last.closeCalls).toBe(0);
    expect(FakeSocket.last.readyState).toBe(1);
  });

  it('"Go to Markets" shows Markets', async () => {
    await failedStockPage();
    flags.starFails = false;
    act(() => link('Go to Markets')?.click());
    await waitFor(() => expect(text()).toContain('2 stocks'));
    expect(text()).not.toContain('Something went wrong');
  });

  it('"Reload page" reloads the page', async () => {
    await failedStockPage();
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    act(() => button('Reload page')?.click());
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('a failing list row shows the list\'s own "Try again", not this screen', async () => {
    setRenderProbe((component) => {
      if (component === 'StockRow') throw new Error('row failed');
    });
    await open('/');
    await waitFor(() => expect(text()).toContain('The list stopped working'));
    expect(button('Try again')).toBeDefined();
    expect(h.container.querySelector('h1')?.textContent).toBe('Markets');
  });

  it('moves focus to the heading after an in-app navigation', async () => {
    await open('/');
    await waitFor(() => expect(text()).toContain('2 stocks'));
    flags.starFails = true;
    act(() => navigateTo('/stocks/AAPL'));
    await waitFor(() => expect(text()).toContain('Something went wrong'));
    expect(document.activeElement).toBe(h.container.querySelector('h1'));
  });

  it('logs once per failure when the next address fails too, and shows a screen that works', async () => {
    const logged = () =>
      vi.mocked(console.error).mock.calls.filter((c) => c[0] === '[app] a screen failed to render')
        .length;
    await failedStockPage();
    const first = logged();
    expect(first).toBeGreaterThan(0);
    // Reset before render: the new address is tried at once. React renders the failing screen
    // and then the fallback, retrying once (2 fallback renders); the old reset-after-commit code
    // drew the fallback once more for the old failure first (3).
    const rendersBefore = flags.fallbackRenders;
    act(() => navigateTo('/stocks/MSFT'));
    await waitFor(() => expect(text()).toContain('Something went wrong'));
    expect(logged()).toBe(first * 2);
    expect(flags.fallbackRenders - rendersBefore).toBeLessThanOrEqual(2);
    flags.starFails = false;
    act(() => navigateTo('/'));
    await waitFor(() => expect(text()).toContain('2 stocks'));
    expect(text()).not.toContain('Something went wrong');
  });
});

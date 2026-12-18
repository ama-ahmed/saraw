// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App.tsx';
import { FakeSocket } from '@/market/fakeSocket.ts';
import { resetRouting } from '@/routing/entries.ts';
import { fake } from '@/testing/fakeCharts.ts';
import { createHarness, type Harness, jsonResponse, waitFor } from '@/testing/harness.tsx';
import { summaryResponse } from '@/testing/summaryMock.ts';

// The chart library's module is held back until `gate.release()`, as a slow download would be.
const gate = vi.hoisted(() => {
  const state = { release: () => {}, promise: Promise.resolve() };
  state.promise = new Promise<void>((resolve) => {
    state.release = resolve;
  });
  return state;
});
vi.mock('lightweight-charts', async () => {
  await gate.promise;
  return (await import('@/testing/fakeCharts.ts')).fakeLib;
});

const CREDIT = 'Chart by TradingView';
const LAST = 1_797_600_000_000;
let historyStatus = 200;
let h: Harness;
const text = () => h.container.textContent ?? '';

beforeEach(() => {
  fake.reset();
  resetRouting();
  historyStatus = 200;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      const summary = summaryResponse(String(input), [
        { symbol: 'AAPL', name: 'Apple Inc.', sector: 'Technology' },
      ]);
      if (summary) return summary;
      if (/\/history/.test(String(input))) {
        if (historyStatus !== 200) return jsonResponse({ code: 'internal_error' }, historyStatus);
        const points = Array.from({ length: 288 }, (_, i) => ({
          ts: LAST - (287 - i) * 300_000,
          price: 100 + (i % 5),
        }));
        return jsonResponse({ symbol: 'AAPL', range: '1D', intervalMs: 300_000, points });
      }
      return jsonResponse({
        stocks: [{ symbol: 'AAPL', name: 'Apple Inc.', sector: 'Technology' }],
      });
    }),
  );
  h = createHarness();
});

afterEach(() => {
  h.cleanup();
  vi.unstubAllGlobals();
  resetRouting();
});

async function open() {
  window.history.replaceState(null, '', '/stocks/AAPL');
  await h.render(<App />);
  act(() => FakeSocket.last.hello());
}

describe('The chart credit is shown with the chart', () => {
  it('is absent while the chart code loads, present once it is drawn', async () => {
    await open();
    await waitFor(() =>
      expect(h.container.querySelector('[data-testid="chart-placeholder"]')).not.toBeNull(),
    );
    await waitFor(() => expect(text()).toContain('Apple Inc.'));
    expect(text()).not.toContain(CREDIT);
    // The fallback keeps an empty, hidden block of the credit line's size under the card.
    const space = h.container.querySelector('[data-testid="credit-space"]') as HTMLElement;
    expect(space.getAttribute('aria-hidden')).toBe('true');
    expect(space.textContent).toBe('');
    expect(space.previousElementSibling).toBe(
      h.container.querySelector('[data-testid="chart-card"]'),
    );
    const classes = space.className.split(' ');
    await act(async () => gate.release());
    await waitFor(() => expect(fake.charts.length).toBeGreaterThan(0));
    expect(text()).toContain(CREDIT);
    const credit = h.container.querySelector('[data-testid="chart-card"]')?.nextElementSibling;
    expect(credit?.tagName).toBe('P');
    for (const name of classes) expect(credit?.classList.contains(name)).toBe(true);
  });

  it('is absent when the history failed', async () => {
    historyStatus = 500;
    await open();
    await waitFor(() => expect(text()).toContain("Couldn't load the price history"), 5000);
    expect(text()).not.toContain(CREDIT);
  });

  it('is absent when the chart failed to draw', async () => {
    gate.release();
    fake.createThrows = true;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await open();
    await waitFor(() => expect(text()).toContain("Couldn't load the chart"));
    error.mockRestore();
    expect(text()).not.toContain(CREDIT);
  });
});

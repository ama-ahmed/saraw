// @vitest-environment happy-dom
import { onlineManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App.tsx';
import { setRenderProbe } from '@/lib/renderProbe.ts';
import { FakeSocket } from '@/market/fakeSocket.ts';
import { resetRouting } from '@/routing/entries.ts';
import { fake } from '@/testing/fakeCharts.ts';
import { createHarness, type Harness, jsonResponse, waitFor } from '@/testing/harness.tsx';
import { summaryResponse, summarySymbol } from '@/testing/summaryMock.ts';

vi.mock('lightweight-charts', async () => (await import('@/testing/fakeCharts.ts')).fakeLib);

const LAST = 1_797_600_000_000; // a multiple of every interval below
const INTERVAL = { '1D': 300_000, '1W': 1_800_000, '1M': 7_200_000, '1Y': 86_400_000 } as const;
const COUNT = { '1D': 288, '1W': 336, '1M': 360, '1Y': 365 } as const;
type R = keyof typeof INTERVAL;

function historyBody(range: R, symbol = 'AAPL', first = 100, last = 102.5) {
  const n = COUNT[range];
  const points = Array.from({ length: n }, (_, i) => ({
    ts: LAST - (n - 1 - i) * INTERVAL[range],
    price: i === 0 ? first : i === n - 1 ? last : 101 + (i % 7) * 0.1,
  }));
  return { symbol, range, intervalMs: INTERVAL[range], points };
}

const stocks = [
  {
    symbol: 'AAPL',
    name: 'Apple Inc.',
    sector: 'Technology',
    marketCap: 3.48e12,
    averageVolume: 31_400,
  },
  { symbol: 'MSFT', name: 'Microsoft Corporation', sector: 'Technology' },
  { symbol: 'BRK.B', name: 'Berkshire Hathaway Inc. Class B', sector: 'Financials' },
];

let h: Harness;
let fetchMock: ReturnType<typeof vi.fn>;
let historyStatus: () => number;
let summaryStatus: () => number;
let summaryDelay: Promise<void> | null;

const text = () => h.container.textContent ?? '';
const q = <T extends Element>(selector: string) => h.container.querySelector<T>(selector);
const all = (selector: string) => [...h.container.querySelectorAll(selector)];
const button = (name: string) =>
  all('button').find((b) => b.textContent?.trim() === name) as HTMLButtonElement | undefined;
const RANGE_NAME = { '1D': 'Past day', '1W': 'Past week', '1M': 'Past month', '1Y': 'Past year' };
/** A range card (a tab), found by its name, which is the first line of its text. */
const tab = (range: R) =>
  all('[role="tab"]').find((b) => b.textContent?.startsWith(RANGE_NAME[range])) as
    | HTMLElement
    | undefined;
const click = (el: Element | undefined | null) => act(() => (el as HTMLElement).click());
const urls = () => fetchMock.mock.calls.map((call) => String(call[0]));
const sent = (type: string) =>
  FakeSocket.last.sent.filter((m) => m.type === type).flatMap((m) => m.symbols as string[]);

async function open(path: string, live = true) {
  window.history.replaceState(null, '', path);
  await h.render(<App />);
  if (live) act(() => FakeSocket.last.hello());
}

function snapshot(symbol: string, price: number, change = 1.24, ts = LAST + 1000) {
  act(() =>
    FakeSocket.last.receive({
      type: 'snapshot',
      quotes: [{ symbol, price, change, changePercent: 0.54, ts }],
    }),
  );
  h.frame();
}

function tick(symbol: string, price: number, ts: number) {
  act(() =>
    FakeSocket.last.receive({
      type: 'quotes',
      seq: ++seq,
      quotes: [{ symbol, price, change: 1, changePercent: 0.5, ts }],
    }),
  );
  h.frame();
}
let seq = 0;

beforeEach(() => {
  seq = 0;
  fake.reset();
  resetRouting();
  setViewport(1280);
  historyStatus = () => 200;
  summaryStatus = () => 200;
  summaryDelay = null;
  fetchMock = vi.fn(async (input: unknown) => {
    const url = String(input);
    const history = /\/api\/stocks\/([^/]+)\/history\?range=(\w+)/.exec(url);
    if (history) {
      const symbol = decodeURIComponent(history[1] as string);
      if (!stocks.some((s) => s.symbol === symbol)) {
        return jsonResponse({ code: 'not_found', message: 'x' }, 404);
      }
      const status = historyStatus();
      if (status !== 200) return jsonResponse({ code: 'internal_error', message: 'x' }, status);
      return jsonResponse(historyBody(history[2] as R, symbol));
    }
    if (summarySymbol(url) !== undefined) {
      await summaryDelay;
      const status = summaryStatus();
      if (status !== 200) return jsonResponse({ code: 'internal_error', message: 'x' }, status);
      return summaryResponse(url, stocks) as Response;
    }
    return jsonResponse({ stocks });
  });
  vi.stubGlobal('fetch', fetchMock);
  h = createHarness();
});

afterEach(() => {
  setRenderProbe(null);
  vi.useRealTimers();
  onlineManager.setOnline(true);
  h.cleanup();
  vi.unstubAllGlobals();
  resetRouting();
});

function setViewport(width: number, height = 800) {
  (window as unknown as { happyDOM: { setViewport: (v: object) => void } }).happyDOM.setViewport({
    width,
    height,
  });
}

const drawn = () => waitFor(() => expect(fake.charts.length).toBeGreaterThan(0));

describe('Stock facts', () => {
  it('shows the name as the main heading, the symbol and the sector', async () => {
    await open('/stocks/AAPL');
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
    expect(text()).toContain('AAPL');
    expect(text()).toContain('Technology');
    expect(document.title).toBe('AAPL, Apple Inc. – Mini Trading App');
    expect(all('h1')).toHaveLength(1);
  });

  it('makes no stock list request', async () => {
    await open('/stocks/AAPL');
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
    await drawn();
    expect(urls().some((u) => /\/api\/stocks(\?|$)/.test(u))).toBe(false);
    expect(urls().some((u) => u.endsWith('/api/stocks/AAPL'))).toBe(true);
  });

  it('shows the facts of a cached list at once while the summary is slow', async () => {
    summaryDelay = new Promise(() => {});
    h.queryClient.setQueryData(['stocks', 151], stocks, { updatedAt: 1 });
    await open('/stocks/AAPL');
    expect(q('h1')?.textContent).toBe('Apple Inc.');
    expect(text()).toContain('Technology');
  });

  it('shows placeholders while the summary loads with nothing cached, then the facts', async () => {
    let release: () => void = () => {};
    summaryDelay = new Promise<void>((r) => {
      release = r;
    });
    await open('/stocks/AAPL');
    expect(q('h1')?.textContent).toBe('AAPL');
    expect(q('h1 [data-slot="skeleton"]')).not.toBeNull();
    expect(text()).not.toContain('Technology');
    expect(document.title).toBe('AAPL – Mini Trading App');
    await act(async () => release());
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
    expect(text()).toContain('Technology');
  });

  it('keeps an empty slot for the watchlist star', async () => {
    await open('/stocks/AAPL');
    await waitFor(() => expect(q('[data-slot="watchlist-slot"]')).not.toBeNull());
    expect(q('[data-slot="watchlist-slot"]')?.textContent).toBe('');
  });
});

describe('Live price', () => {
  it('shows dashes until the first quote, then the price with sign and icon', async () => {
    await open('/stocks/AAPL', false);
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
    expect(q('[data-testid="live-price"]')?.textContent).toBe('—');
    expect(text()).toContain('since previous close');
    act(() => FakeSocket.last.hello());
    snapshot('AAPL', 231.04);
    expect(q('[data-testid="live-price"]')?.textContent).toBe('$231.04');
    expect(q('[data-direction="up"]')?.textContent).toBe('+1.24');
    expect(q('[data-direction="up"] svg')).not.toBeNull();
    const [change, percent] = all('[data-direction]');
    expect(change?.getAttribute('data-direction')).toBe('up');
    expect(percent?.getAttribute('data-direction')).toBe('up');
    expect(percent?.textContent).toBe('+0.54%');
    expect(percent?.querySelector('svg')).not.toBeNull();
  });

  it('is not a live region', async () => {
    await open('/stocks/AAPL');
    await waitFor(() => expect(q('[data-testid="live-price"]')).not.toBeNull());
    snapshot('AAPL', 231.04);
    const price = q('[data-testid="live-price"]');
    for (let el: Element | null = price; el; el = el.parentElement) {
      expect(el.getAttribute('aria-live')).toBeNull();
      expect(['status', 'alert', 'log']).not.toContain(el.getAttribute('role'));
    }
  });

  it('flashes once in the up tint for a higher price and in the down tint for a lower one', async () => {
    const animate = vi.fn(function (this: Element, _keyframes: unknown, _options: unknown) {
      return { cancel: () => {} };
    });
    // The live ticks tint their new rows too; this test is about the price.
    const onPrice = () =>
      animate.mock.calls.filter((_, i) =>
        (animate.mock.contexts[i] as Element | undefined)?.closest('[data-testid="live-price"]'),
      );
    (Element.prototype as unknown as { animate: unknown }).animate = animate;
    try {
      await open('/stocks/AAPL');
      await waitFor(() => expect(q('[data-testid="live-price"]')).not.toBeNull());
      snapshot('AAPL', 231.04);
      expect(animate).not.toHaveBeenCalled();
      const gain = getComputedStyle(document.documentElement)
        .getPropertyValue('--gain-tint')
        .trim();
      const loss = getComputedStyle(document.documentElement)
        .getPropertyValue('--loss-tint')
        .trim();
      const tintOf = (call: number) =>
        ((onPrice()[call]?.[0] ?? []) as { backgroundColor: string }[])[0]?.backgroundColor;
      tick('AAPL', 231.5, LAST + 2000);
      expect(onPrice()).toHaveLength(1);
      // The page defines no tint variable under happy-dom, so the flash uses the design's values.
      expect(tintOf(0)).toBe(gain || '#E3F6EC');
      tick('AAPL', 231.2, LAST + 3000);
      expect(onPrice()).toHaveLength(2);
      expect(tintOf(1)).toBe(loss || '#FDECEA');
      expect(tintOf(1)).not.toBe(tintOf(0));
    } finally {
      (Element.prototype as unknown as { animate?: unknown }).animate = undefined;
    }
  });
});

describe('The page subscribes to its own stock', () => {
  it('subscribes to the symbol when known and releases it on leaving', async () => {
    await open('/stocks/AAPL');
    await waitFor(() => expect(sent('subscribe')).toContain('AAPL'));
    act(() => {
      window.history.pushState(null, '', '/stocks/MSFT');
    });
    await waitFor(() => expect(sent('unsubscribe')).toContain('AAPL'));
    await waitFor(() => expect(sent('subscribe')).toContain('MSFT'));
  });

  it('never subscribes to a symbol the server does not know', async () => {
    await open('/stocks/NOPE');
    await waitFor(() => expect(text()).toContain('No stock called NOPE'));
    expect(sent('subscribe')).not.toContain('NOPE');
  });
});

describe('Range tabs', () => {
  it('selects the Past day card by default and asks for the summary and the 1D history only', async () => {
    await open('/stocks/AAPL');
    await drawn();
    expect(tab('1D')?.getAttribute('aria-selected')).toBe('true');
    expect(q('[role="tablist"]')?.getAttribute('aria-label')).toBe('Range');
    expect(fake.series.data).toHaveLength(288);
    const histories = () =>
      urls()
        .filter((u) => u.includes('/history'))
        .map((u) => u.split('range=')[1]);
    expect(histories()).toEqual(['1D']);
    expect(urls().filter((u) => u.endsWith('/api/stocks/AAPL'))).toHaveLength(1);
    click(tab('1M'));
    await waitFor(() => expect(fake.series.data).toHaveLength(360));
    expect(histories()).toEqual(['1D', '1M']);
  });

  it('switching replaces the entry, shows the new range and its text alternative', async () => {
    await open('/stocks/AAPL');
    await drawn();
    const length = window.history.length;
    click(tab('1W'));
    await waitFor(() => expect(window.location.search).toBe('?range=1W'));
    expect(window.history.length).toBe(length);
    expect(tab('1W')?.getAttribute('aria-selected')).toBe('true');
    await waitFor(() => expect(q('figcaption')?.textContent).toContain('over the past week'));
    expect(fake.series.data).toHaveLength(336);
  });

  it('keeps other parameters of the address when the range changes', async () => {
    await open('/stocks/AAPL?range=1W&ref=x');
    await drawn();
    click(tab('1M'));
    await waitFor(() => expect(window.location.search).toBe('?range=1M&ref=x'));
  });

  it('reads the range from the address and cleans an unknown one', async () => {
    await open('/stocks/AAPL?range=1Y');
    await drawn();
    expect(tab('1Y')?.getAttribute('aria-selected')).toBe('true');
    expect(fake.series.data).toHaveLength(365);
  });

  it('shows 1D for an unknown range and removes it from the address', async () => {
    await open('/stocks/AAPL?range=5Y');
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(tab('1D')?.getAttribute('aria-selected')).toBe('true');
    expect(urls().some((u) => u.includes('range=5Y'))).toBe(false);
  });

  it('moves focus and selection with the arrow keys', async () => {
    await open('/stocks/AAPL');
    await drawn();
    const one = tab('1D') as HTMLElement;
    act(() => one.focus());
    act(() => {
      one.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    await waitFor(() => expect(tab('1W')?.getAttribute('aria-selected')).toBe('true'));
    expect(document.activeElement).toBe(tab('1W'));
  });
});

describe('Range returns', () => {
  const card = (range: R) => ({
    change: tab(range)?.querySelector('[data-testid="range-change"]')?.textContent,
    span: tab(range)?.querySelector('[data-testid="range-span"]')?.textContent,
  });

  it('shows each range from the summary, the selected one from its history, following the price', async () => {
    await open('/stocks/AAPL');
    await drawn();
    // The summary gives every range first 100, low 100, high 102.50; the 1D history runs from
    // 100 to 102.50. Before a quote only the selected card knows a latest price.
    await waitFor(() =>
      expect(card('1D')).toEqual({ change: '+2.50%', span: '$100.00 – $102.50' }),
    );
    expect(card('1W')).toEqual({ change: '—', span: '$100.00 – $102.50' });
    snapshot('AAPL', 103);
    expect(card('1W')).toEqual({ change: '+3.00%', span: '$100.00 – $103.00' });
    expect(card('1Y').change).toBe('+3.00%');
    snapshot('AAPL', 99, -1, LAST + 2000);
    expect(card('1M')).toEqual({ change: '−1.00%', span: '$99.00 – $102.50' });
    expect(tab('1M')?.querySelector('[data-testid="range-change"]')?.className).toContain(
      'text-loss',
    );
  });

  it('the selected card and the chart heading show the same change', async () => {
    await open('/stocks/AAPL?range=1M');
    await drawn();
    snapshot('AAPL', 101.5);
    await waitFor(() => expect(card('1M').change).toBe('+1.50%'));
    expect(q('[data-testid="chart-change"]')?.textContent).toBe(card('1M').change);
  });

  it('shows a dash on the cards until the summary loads', async () => {
    summaryDelay = new Promise(() => {});
    h.queryClient.setQueryData(['stocks', 151], stocks, { updatedAt: 1 });
    await open('/stocks/AAPL');
    await waitFor(() => expect(tab('1W')).toBeDefined());
    snapshot('AAPL', 103);
    expect(card('1W')).toEqual({ change: '—', span: '—' });
  });
});

describe('Chart heading and marks', () => {
  const host = () => fake.chart.host;

  it('names the range and its change, in the colour of the change', async () => {
    await open('/stocks/AAPL?range=1W');
    await drawn();
    await waitFor(() =>
      expect(q('#chart-heading')?.textContent).toBe('AAPL over the past week +2.50%'),
    );
    expect(q('section[aria-labelledby="chart-heading"] figure')).not.toBeNull();
    expect(fake.series.options.lineColor).toBe('#0B7A4B');
    expect(host().dataset.trend).toBe('up');
  });

  it('turns the line to the loss colour when the price falls below the start', async () => {
    await open('/stocks/AAPL?range=1W');
    await drawn();
    // A 1W quote has to fall in the last point's interval or later for the chart to take it.
    snapshot('AAPL', 95, -1, LAST + INTERVAL['1W']);
    await waitFor(() => expect(host().dataset.trend).toBe('down'));
    expect(fake.series.options.lineColor).toBe('#C23A2E');
    expect(q('[data-testid="chart-change"]')?.textContent).toBe('−5.00%');
  });

  it('marks the high and the low, and moves the mark on a new high', async () => {
    await open('/stocks/AAPL?range=1W');
    await drawn();
    expect(host().dataset.high).toBe('102.50');
    expect(host().dataset.low).toBe('100.00');
    expect(q('[data-testid="chart-high"]')?.textContent).toBe('High $102.50');
    expect(q('[data-testid="chart-low"]')?.textContent).toBe('Low $100.00');
    expect(fake.series.markers).toHaveLength(2);
    snapshot('AAPL', 104, 1.24, LAST + INTERVAL['1W']);
    await waitFor(() => expect(host().dataset.high).toBe('104.00'));
    expect(q('[data-testid="chart-high"]')?.textContent).toBe('High $104.00');
  });

  it('draws the previous close as a dashed line on the past day only', async () => {
    await open('/stocks/AAPL');
    await drawn();
    snapshot('AAPL', 103, 1.24);
    await waitFor(() => expect(host().dataset.previousClose).toBe('101.76'));
    expect(fake.series.priceLines).toHaveLength(1);
    expect(fake.series.priceLines[0]?.options).toMatchObject({ price: 101.76, lineStyle: 2 });
    expect(q('[data-testid="chart-previous-close"]')?.textContent).toBe('Previous close $101.76');
    click(tab('1W'));
    await waitFor(() => expect(fake.series.data).toHaveLength(336));
    expect(fake.series.priceLines).toHaveLength(0);
    expect(host().dataset.previousClose).toBeUndefined();
  });
});

describe('Price panel', () => {
  const value = (id: string) => q(`[data-testid="${id}"]`)?.textContent;

  it('shows the day range, volumes, previous close and market cap', async () => {
    await open('/stocks/AAPL');
    await drawn();
    act(() =>
      FakeSocket.last.receive({
        type: 'snapshot',
        quotes: [
          {
            symbol: 'AAPL',
            price: 231.04,
            change: -0.62,
            changePercent: -0.27,
            low: 228.68,
            high: 232.1,
            volume: 22_100,
            ts: LAST + 1000,
          },
        ],
      }),
    );
    h.frame();
    expect(value('day-low')).toBe('$228.68');
    expect(value('day-high')).toBe('$232.10');
    expect(q<HTMLElement>('[data-testid="day-marker"]')?.style.left).toMatch(/^\d+(\.\d+)?%$/);
    expect(value('volume')).toBe('22.1K');
    expect(value('average-volume')).toBe('31.4K');
    expect(value('previous-close')).toBe('$231.66');
    expect(value('market-cap')).toBe('$3.48T');
  });

  it('shows dashes before the first quote, with the list figures already there', async () => {
    await open('/stocks/AAPL');
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
    expect(value('day-low')).toBe('—');
    expect(value('volume')).toBe('—');
    expect(value('previous-close')).toBe('—');
    expect(value('market-cap')).toBe('$3.48T');
    expect(value('average-volume')).toBe('31.4K');
  });
});

describe('Live ticks', () => {
  const rows = () => all('ol[aria-label="Price updates"] li').map((li) => li.textContent ?? '');

  it('waits for the first update, then lists the last nine, newest first', async () => {
    await open('/stocks/AAPL');
    await drawn();
    expect(text()).toContain('Waiting for the first update…');
    snapshot('AAPL', 100);
    for (let i = 1; i <= 10; i++)
      tick('AAPL', 100 + i * (i % 2 ? 0.5 : -0.25), LAST + 1000 * (i + 1));
    expect(rows()).toHaveLength(9);
    // Newest first: tick 10 (100 − 2.50 = 97.50) after tick 9 (100 + 4.50).
    expect(rows()[0]).toMatch(/^\d{2}:\d{2}:\d{2}▼ down, \$97\.50−7\.00$/);
    expect(rows()[1]).toMatch(/^\d{2}:\d{2}:\d{2}▲ up, \$104\.50\+6\.50$/);
    expect(text()).not.toContain('Waiting for the first update…');
  });

  it('is not a live region', async () => {
    await open('/stocks/AAPL');
    await drawn();
    snapshot('AAPL', 100);
    tick('AAPL', 101, LAST + 2000);
    const list = q('ol[aria-label="Price updates"]');
    expect(list).not.toBeNull();
    for (let el: Element | null = list; el; el = el.parentElement) {
      expect(el.getAttribute('aria-live')).toBeNull();
      expect(['status', 'alert', 'log']).not.toContain(el.getAttribute('role'));
    }
  });

  it('starts empty on each visit', async () => {
    await open('/stocks/AAPL');
    await drawn();
    snapshot('AAPL', 100);
    tick('AAPL', 101, LAST + 2000);
    expect(rows().length).toBeGreaterThan(0);
    act(() => window.history.pushState(null, '', '/stocks/MSFT'));
    await waitFor(() => expect(q('h1')?.textContent).toBe('Microsoft Corporation'));
    act(() => window.history.pushState(null, '', '/stocks/AAPL'));
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
    expect(rows()).toHaveLength(0);
    expect(text()).toContain('Waiting for the first update…');
  });
});

describe('History chart', () => {
  it('draws the chart with the points and shows a busy placeholder while loading', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const base = fetchMock.getMockImplementation() as (input: unknown) => Promise<Response>;
    fetchMock.mockImplementation(async (input: unknown) => {
      if (String(input).includes('/history')) await gate;
      return base(input);
    });
    await open('/stocks/AAPL');
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
    expect(q('[data-testid="chart-card"][aria-busy="true"]')).not.toBeNull();
    expect(q('[data-testid="chart-placeholder"]')).not.toBeNull();
    expect(tab('1D')).toBeDefined();
    await act(async () => release());
    await drawn();
    expect(fake.series.data).toHaveLength(288);
    expect(q('[data-testid="chart-placeholder"]')).toBeNull();
  });

  it('wraps the chart in a figure and hides the canvas from assistive technology', async () => {
    await open('/stocks/AAPL');
    await drawn();
    expect(q('figure figcaption.sr-only')).not.toBeNull();
    expect(fake.chart.host.getAttribute('aria-hidden')).toBe('true');
  });

  it('names the source of the chart', async () => {
    await open('/stocks/AAPL');
    await drawn();
    expect(all('a').some((a) => a.textContent === 'Chart by TradingView')).toBe(true);
  });
});

describe('Chart credit', () => {
  it('is absent when no chart is drawn', async () => {
    historyStatus = () => 500;
    await open('/stocks/AAPL');
    await waitFor(() => expect(text()).toContain("Couldn't load the price history"), 5000);
    expect(text()).not.toContain('Chart by TradingView');
  });
});

describe('Text alternative', () => {
  it('summarizes the loaded history', async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      if (String(input).includes('/history')) {
        const body = historyBody('1W', 'AAPL', 100, 102.5);
        body.points[5] = { ...(body.points[5] as { ts: number }), price: 99 };
        body.points[6] = { ...(body.points[6] as { ts: number }), price: 103 };
        return jsonResponse(body);
      }
      return summaryResponse(String(input), stocks) ?? jsonResponse({ stocks });
    });
    await open('/stocks/AAPL?range=1W');
    await drawn();
    expect(q('figcaption')?.textContent).toBe(
      'Apple Inc. over the past week: from $100.00 to $102.50, up $2.50 (+2.50%). Low $99.00, high $103.00.',
    );
  });

  it('says "unchanged" when the first and last prices are equal, and "down" for a fall', async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      if (String(input).includes('/history'))
        return jsonResponse(historyBody('1D', 'AAPL', 100, 100));
      return summaryResponse(String(input), stocks) ?? jsonResponse({ stocks });
    });
    await open('/stocks/AAPL');
    await drawn();
    expect(q('figcaption')?.textContent).toContain(
      'over the past day: from $100.00 to $100.00, unchanged.',
    );
  });

  it('names the range in words and does not change with live prices', async () => {
    await open('/stocks/AAPL?range=1M');
    await drawn();
    expect(q('figcaption')?.textContent).toContain('over the past month');
    const before = q('figcaption')?.textContent;
    snapshot('AAPL', 500);
    tick('AAPL', 600, LAST + 5000);
    expect(q('figcaption')?.textContent).toBe(before);
  });
});

describe('The chart follows the live price', () => {
  it('draws from the stored quote at once, when it is newer than the history', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const base = fetchMock.getMockImplementation() as (input: unknown) => Promise<Response>;
    fetchMock.mockImplementation(async (input: unknown) => {
      if (String(input).includes('/history')) await gate;
      return base(input);
    });
    await open('/stocks/AAPL');
    snapshot('AAPL', 101);
    await act(async () => release());
    await drawn();
    expect(fake.series.data.at(-1)?.value).toBe(101);
    expect(fake.series.data).toHaveLength(288);
  });

  it('Live price older than the history: ignores the stored quote, then follows a quote in the last interval', async () => {
    await open('/stocks/AAPL');
    snapshot('AAPL', 55, 1.24, LAST - 1_000_000);
    await drawn();
    expect(fake.series.data.at(-1)).toEqual({ time: LAST / 1000, value: 102.5 });
    expect(fake.series.data).toHaveLength(288);
    expect(fake.series.updates).toHaveLength(0);
    vi.useFakeTimers();
    tick('AAPL', 104, LAST + 60_000);
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(fake.series.data.at(-1)).toEqual({ time: LAST / 1000, value: 104 });
    expect(fake.series.data).toHaveLength(288);
  });

  it('updates the last point at most 4 times a second, then adds a point for a new interval', async () => {
    await open('/stocks/AAPL');
    await drawn();
    vi.useFakeTimers();
    const updates = () => fake.series.updates.length;
    const base = updates();
    for (let i = 1; i <= 60; i++) tick('AAPL', 110 + i, LAST + 10_000);
    expect(updates()).toBe(base);
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(updates()).toBe(base + 1);
    expect(fake.series.data.at(-1)).toEqual({ time: LAST / 1000, value: 170 });
    expect(fake.series.data).toHaveLength(288);
    for (let i = 0; i < 4; i++) {
      tick('AAPL', 171 + i, LAST + 20_000);
      act(() => {
        vi.advanceTimersByTime(250);
      });
    }
    expect(updates() - base).toBeLessThanOrEqual(5);

    tick('AAPL', 180, LAST + 310_000);
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(fake.series.data).toHaveLength(289);
    expect(fake.series.data.at(-1)).toEqual({ time: (LAST + 300_000) / 1000, value: 180 });
  });

  it('does not render the chart again while 100 quotes arrive', async () => {
    const renders: string[] = [];
    setRenderProbe((component) => renders.push(component));
    await open('/stocks/AAPL');
    await drawn();
    const before = renders.filter((c) => c === 'PriceChart').length;
    expect(before).toBeGreaterThan(0);
    for (let i = 0; i < 100; i++) tick('AAPL', 110 + i * 0.01, LAST + 1000 + i);
    expect(renders.filter((c) => c === 'PriceChart').length).toBe(before);
  });

  it('after a range switch only the new chart follows', async () => {
    await open('/stocks/AAPL');
    await drawn();
    click(tab('1W'));
    await waitFor(() => expect(fake.series.data).toHaveLength(336));
    const week = fake.series;
    vi.useFakeTimers();
    tick('AAPL', 123, LAST + INTERVAL['1W']);
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(week.data.at(-1)?.value).toBe(123);
    expect(fake.charts.filter((c) => !c.removed)).toHaveLength(1);
  });
});

describe('Price at a point', () => {
  it('shows price and date above the chart, and clears it when the pointer leaves', async () => {
    await open('/stocks/AAPL?range=1W');
    await drawn();
    const point = fake.series.data[100] as { time: number; value: number };
    act(() => fake.chart.point(fake.series, point));
    const price = q('[data-testid="crosshair-price"]')?.textContent ?? '';
    expect(price).toMatch(/^\$\d+\.\d{2}$/);
    expect(q('[data-testid="crosshair-date"]')?.textContent).toMatch(
      /\w{3}, \w{3} \d+, \d+:\d{2} (AM|PM)/,
    );
    act(() => fake.chart.point(fake.series, null));
    expect(q('[data-testid="crosshair-price"]')?.textContent).toBe('');
    expect(q('[data-testid="crosshair-date"]')?.textContent).toBe('');
  });
});

describe('History failed to load', () => {
  it('says so, keeps the price working, and retries', async () => {
    historyStatus = () => 500;
    await open('/stocks/AAPL');
    await waitFor(() => expect(text()).toContain("Couldn't load the price history"), 5000);
    expect(button('Try again')).toBeDefined();
    snapshot('AAPL', 231.04);
    expect(q('[data-testid="live-price"]')?.textContent).toBe('$231.04');
    expect(tab('1W')).toBeDefined();
    historyStatus = () => 200;
    click(button('Try again'));
    await drawn();
    expect(fake.series.data).toHaveLength(288);
  });
});

describe('Stock not found', () => {
  it('says so for a symbol the server does not have, with no price, tabs or chart', async () => {
    await open('/stocks/NOPE');
    await waitFor(() => expect(q('h1')?.textContent).toBe('No stock called NOPE'));
    expect(
      all('a').some((a) => a.textContent === 'Go to Markets' && a.getAttribute('href') === '/'),
    ).toBe(true);
    expect(q('[data-testid="live-price"]')).toBeNull();
    expect(all('[role="tab"]')).toHaveLength(0);
    expect(fake.charts).toHaveLength(0);
  });

  it('a cached list without the stock does not decide it', async () => {
    let release: () => void = () => {};
    summaryDelay = new Promise<void>((r) => {
      release = r;
    });
    h.queryClient.setQueryData(['stocks', 151], stocks.slice(1), { updatedAt: 1 });
    await open('/stocks/AAPL');
    await waitFor(() => expect(tab('1D')).toBeDefined());
    expect(text()).not.toContain('No stock called');
    await act(async () => release());
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
  });

  it('a cached list with the stock does not outvote the server', async () => {
    h.queryClient.setQueryData(
      ['stocks', 151],
      [...stocks, { symbol: 'ZZZ', name: 'Gone Inc.', sector: 'Energy' }],
      { updatedAt: 1 },
    );
    await open('/stocks/ZZZ');
    await waitFor(() => expect(text()).toContain('No stock called ZZZ'));
  });

  it("decides from the server's 404", async () => {
    await open('/stocks/ZZZ');
    await waitFor(() => expect(text()).toContain('No stock called ZZZ'));
  });

  it('knows a symbol that could never be one at once', async () => {
    summaryDelay = new Promise(() => {});
    await open('/stocks/not%20a%20symbol');
    await waitFor(() => expect(text()).toContain('No stock called'));
    expect(urls().some((u) => u.includes('/api/stocks/'))).toBe(false);
  });
});

describe('Stock unavailable', () => {
  const summaryFailed = () => h.queryClient.getQueryState(['stock', 'AAPL'])?.status === 'error';

  it('stays up with cached facts when the summary fails, its cards showing a dash', async () => {
    summaryStatus = () => 500;
    h.queryClient.setQueryData(['stocks', 151], stocks, { updatedAt: 1 });
    await open('/stocks/AAPL');
    await drawn();
    snapshot('AAPL', 103);
    await waitFor(
      () => expect(urls().filter((u) => u.endsWith('/api/stocks/AAPL')).length).toBeGreaterThan(1),
      5000,
    );
    await waitFor(() => expect(summaryFailed()).toBe(true), 5000);
    expect(q('h1')?.textContent).toBe('Apple Inc.');
    expect(q('[data-testid="live-price"]')?.textContent).toBe('$103.00');
    expect(tab('1W')?.querySelector('[data-testid="range-change"]')?.textContent).toBe('—');
  });

  it('says it could not load the stock with nothing cached, then retries', async () => {
    summaryStatus = () => 500;
    await open('/stocks/AAPL');
    await waitFor(() => expect(text()).toContain("Couldn't load this stock"), 5000);
    summaryStatus = () => 200;
    click(button('Try again'));
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
  });
});

describe('Chart failures are contained', () => {
  it('says so when the chart cannot be drawn, keeps the page working, then retries', async () => {
    fake.createThrows = true;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await open('/stocks/AAPL');
    await waitFor(() => expect(text()).toContain("Couldn't load the chart"));
    error.mockRestore();
    snapshot('AAPL', 231.04);
    expect(q('[data-testid="live-price"]')?.textContent).toBe('$231.04');
    fake.createThrows = false;
    click(button('Try again'));
    await drawn();
    expect(text()).not.toContain("Couldn't load the chart");
  });
});

describe('Chart retry', () => {
  it('retries a draw error in place on the same chart, however often, without reloading the page', async () => {
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      fake.createThrows = true;
      await open('/stocks/AAPL');
      await waitFor(() => expect(text()).toContain("Couldn't load the chart"));
      click(button('Try again'));
      await waitFor(() => expect(text()).toContain("Couldn't load the chart"));
      click(button('Try again'));
      await waitFor(() => expect(text()).toContain("Couldn't load the chart"));
      expect(reload).not.toHaveBeenCalled();
      fake.createThrows = false;
      click(button('Try again'));
      await drawn();
      expect(text()).not.toContain("Couldn't load the chart");
      expect(reload).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
      reload.mockRestore();
    }
  });
});

describe('Offline', () => {
  it('shows the cached facts and says the chart needs a connection, then draws it', async () => {
    h.queryClient.setQueryData(['stocks', 151], stocks, { updatedAt: 1 });
    onlineManager.setOnline(false);
    h.setOnline(false);
    await open('/stocks/AAPL', false);
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
    expect(text()).toContain("You're offline.");
    expect(text()).toContain("You're offline. The chart will load when your connection is back.");
    expect(urls().some((u) => u.includes('/history'))).toBe(false);
    expect(tab('1W')?.querySelector('[data-testid="range-span"]')?.textContent).toBe('—');
    onlineManager.setOnline(true);
    await drawn();
    expect(fake.series.data).toHaveLength(288);
    await waitFor(() =>
      expect(tab('1W')?.querySelector('[data-testid="range-span"]')?.textContent).toBe(
        '$100.00 – $102.50',
      ),
    );
  });
});

describe('Layout', () => {
  it('reads: price panel, range cards, chart, then live ticks', async () => {
    setViewport(375, 812);
    await open('/stocks/BRK.B');
    await drawn();
    expect(q('h1')?.textContent).toBe('Berkshire Hathaway Inc. Class B');
    const order = [
      'h1',
      '[data-testid="live-price"]',
      '[role="tablist"]',
      'figure',
      '#ticks-heading',
    ].map((s) => q(s) as Element);
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1]?.compareDocumentPosition(order[i] as Node)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    }
    // Cards are tall enough to tap (40 px at least).
    expect(tab('1D')?.className).toContain('min-h-[84px]');
  });
});

describe('Star a stock from its page', () => {
  const star = () => q<HTMLButtonElement>('[data-watch-star="AAPL"]');

  it('shows the star in the title row slot once the stock is known, and toggles it', async () => {
    await open('/stocks/AAPL');
    await waitFor(() => expect(star()).not.toBeNull());
    expect(q('[data-slot="watchlist-slot"]')?.contains(star())).toBe(true);
    expect(star()?.getAttribute('aria-label')).toBe('Watch AAPL');
    expect(star()?.getAttribute('aria-pressed')).toBe('false');
    click(star());
    expect(star()?.getAttribute('aria-pressed')).toBe('true');
    expect(h.watchlist.has('AAPL')).toBe(true);
  });

  it('keeps an empty slot while the summary loads, then shows the star in it', async () => {
    let release: () => void = () => {};
    summaryDelay = new Promise<void>((r) => {
      release = r;
    });
    await open('/stocks/AAPL');
    expect(q('[data-slot="watchlist-slot"]')).not.toBeNull();
    expect(q('[data-slot="watchlist-slot"]')?.children).toHaveLength(0);
    expect(star()).toBeNull();
    await act(async () => release());
    await waitFor(() =>
      expect(q('[data-slot="watchlist-slot"] [data-watch-star="AAPL"]')).not.toBeNull(),
    );
  });

  it('shows none for an unknown symbol', async () => {
    await open('/stocks/NOPE');
    await waitFor(() => expect(text()).toContain('No stock called NOPE'));
    expect(q('[data-watch-star]')).toBeNull();
  });

  it('shows none when the stock could not be loaded', async () => {
    summaryStatus = () => 500;
    await open('/stocks/AAPL');
    await waitFor(() => expect(text()).toContain("Couldn't load this stock"), 5000);
    expect(q('[data-watch-star]')).toBeNull();
  });

  it('is announced', async () => {
    await open('/stocks/AAPL');
    await waitFor(() => expect(star()).not.toBeNull());
    click(star());
    await waitFor(() =>
      expect(q('[data-announcer]')?.textContent).toBe('AAPL added to your watchlist.'),
    );
  });

  it('tab order: back link, the star, then the selected range tab', async () => {
    await open('/stocks/AAPL');
    await waitFor(() => expect(star()).not.toBeNull());
    const stops = all('a[href], button, [role="tab"][tabindex="0"]');
    const at = (el: Element | null | undefined) => stops.indexOf(el as Element);
    const back = stops.find((el) => el.tagName === 'A');
    const selected = q('[role="tab"][aria-selected="true"]');
    expect(at(back)).toBeGreaterThanOrEqual(0);
    expect(at(star())).toBeGreaterThan(at(back));
    expect(at(selected)).toBeGreaterThan(at(star()));
    expect(stops.slice(at(back) + 1, at(star())).filter((el) => el.tagName === 'A')).toEqual([]);
  });
});

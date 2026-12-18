// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App.tsx';
import { setRenderProbe } from '@/lib/renderProbe.ts';
import { FakeSocket } from '@/market/fakeSocket.ts';
import { useQuote } from '@/market/market.tsx';
import { resetRouting } from '@/routing/entries.ts';
import { fake } from '@/testing/fakeCharts.ts';
import {
  createHarness,
  type Harness,
  jsonResponse,
  makeStocks,
  typeInto,
  waitFor,
} from '@/testing/harness.tsx';
import { stubBoxSize } from '@/testing/layout.ts';
import { memoryStorage } from '@/testing/memoryStorage.ts';
import { openSettings } from '@/testing/settings.ts';
import { summaryResponse } from '@/testing/summaryMock.ts';
import { WATCHLIST_KEY } from '@/watchlist/store.ts';
import { Markets } from './Markets.tsx';
import { StatsReadout } from './StatsReadout.tsx';
import { SummaryStrip } from './SummaryStrip.tsx';

vi.mock('lightweight-charts', async () => (await import('@/testing/fakeCharts.ts')).fakeLib);

let h: Harness;
let fetchMock: ReturnType<typeof vi.fn>;

const text = () => h.container.textContent ?? '';
// The Stream settings panel renders in a portal, so queries look at the whole document.
const q = <T extends Element>(selector: string) => document.querySelector<T>(selector);
const all = (selector: string) => [...document.querySelectorAll(selector)];
const click = (el: Element | undefined | null) => act(() => (el as HTMLElement).click());
const button = (name: string) =>
  all('button').find((b) => b.textContent?.trim() === name) as HTMLButtonElement;
const address = () => window.location.pathname + window.location.search;
const configs = () => FakeSocket.last.sent.filter((m) => m.type === 'config');
const urls = () => fetchMock.mock.calls.map((call) => String(call[0]));
const select = () => q<HTMLSelectElement>('#stock-count') as HTMLSelectElement;

function pick(element: HTMLSelectElement, value: string) {
  act(() => {
    element.value = value;
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

function setViewport(width: number, height = 800) {
  (window as unknown as { happyDOM: { setViewport: (v: object) => void } }).happyDOM.setViewport({
    width,
    height,
  });
}

/** The server's answer: the first `count` stocks. */
function serveLists(override: (count: number) => Response | undefined = () => undefined) {
  fetchMock.mockImplementation(async (input: unknown) => {
    const count = Number(/count=(\d+)/.exec(String(input))?.[1] ?? 151);
    return override(count) ?? jsonResponse({ stocks: makeStocks(count) });
  });
}

async function open(path = '/', ui: React.ReactNode = <Markets />) {
  window.history.replaceState(null, '', path);
  await h.render(ui);
  await waitFor(() =>
    expect(q('tbody tr[aria-rowindex], ul li, [data-slot="empty"]')).not.toBeNull(),
  );
}

beforeEach(() => {
  setViewport(1280);
  stubBoxSize();
  resetRouting();
  fake.reset();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  fetchMock = vi.fn();
  serveLists();
  vi.stubGlobal('fetch', fetchMock);
  h = createHarness({ rowsPerTick: 20 });
});

afterEach(() => {
  vi.restoreAllMocks();
  setRenderProbe(null);
  vi.useRealTimers();
  h.cleanup();
  vi.unstubAllGlobals();
  resetRouting();
});

function Readers({ symbols }: { symbols: string[] }) {
  return (
    <>
      {symbols.map((symbol) => (
        <Reader key={symbol} symbol={symbol} />
      ))}
    </>
  );
}
function Reader({ symbol }: { symbol: string }) {
  useQuote(symbol, { retain: false });
  return null;
}

describe('Stocks setting in the Stream settings panel', () => {
  it('Default: 151, asked with count=151', async () => {
    await open();
    await openSettings(h.container);
    expect(select().value).toBe('151');
    expect([...select().options].map((o) => o.textContent)).toEqual([
      '151',
      '1,000',
      '5,000',
      '20,000',
    ]);
    expect(text()).toContain('151 stocks');
    expect(urls()).toHaveLength(1);
    expect(urls()[0]).toMatch(/\/api\/stocks\?count=151$/);
  });

  it('Pick 20,000: the address is replaced, the header follows, search and sort stay', async () => {
    await open();
    await openSettings(h.container);
    const entries = window.history.length;
    typeInto(q<HTMLInputElement>('#stock-search') as HTMLInputElement, 'Company');
    click(
      all('th')
        .find((th) => th.textContent?.trim() === 'Sector')
        ?.querySelector('button'),
    );
    pick(select(), '20000');
    expect(address()).toBe('/?stocks=20000');
    expect(window.history.length).toBe(entries);
    expect(select().value).toBe('20000');
    await waitFor(() => expect(text()).toContain('of 20,000 stocks'));
    expect(q<HTMLInputElement>('#stock-search')?.value).toBe('Company');
    expect(
      all('th')
        .find((th) => th.textContent?.trim() === 'Sector')
        ?.getAttribute('aria-sort'),
    ).toBe('ascending');
    expect(urls().at(-1)).toMatch(/count=20000$/);
  });

  it('Back to the default removes only stocks from the address', async () => {
    await open('/?view=watchlist&stocks=5000');
    await openSettings(h.container);
    expect(select().value).toBe('5000');
    pick(select(), '151');
    expect(address()).toBe('/?view=watchlist');
  });

  it('shows the loading state only the first time a size is picked', async () => {
    await open();
    await openSettings(h.container);
    let release: (r: Response) => void = () => {};
    fetchMock.mockImplementation(
      (input: unknown) =>
        new Promise<Response>((resolve) => {
          const count = Number(/count=(\d+)/.exec(String(input))?.[1]);
          if (count === 1000) release = resolve;
          else resolve(jsonResponse({ stocks: makeStocks(count) }));
        }),
    );
    pick(select(), '1000');
    expect(select().value).toBe('1000');
    expect(q('[data-testid="list-skeleton"]')).not.toBeNull();
    await act(async () => release(jsonResponse({ stocks: makeStocks(1000) })));
    await waitFor(() => expect(text()).toContain('1,000 stocks'));
    pick(select(), '151');
    await waitFor(() => expect(text()).toContain('151 stocks'));
    // Picked again: the rows are there at once, from memory, while the list is fetched again.
    pick(select(), '1000');
    expect(q('[data-testid="list-skeleton"]')).toBeNull();
    expect(text()).toContain('1,000 stocks');
    expect(urls().filter((u) => u.endsWith('count=1000'))).toHaveLength(2);
  });

  it('Server cannot be reached for the new size: the error, and the control shows it', async () => {
    await open();
    await openSettings(h.container);
    serveLists((count) =>
      count === 1000 ? jsonResponse({ code: 'internal_error', message: 'x' }, 500) : undefined,
    );
    pick(select(), '1000');
    await waitFor(() => expect(text()).toContain("Couldn't load the stock list"), 5000);
    expect(button('Try again')).toBeDefined();
    expect(select().value).toBe('1000');
  });

  it('shows the stocks it receives when the server answers fewer than asked', async () => {
    await open();
    await openSettings(h.container);
    serveLists((count) =>
      count === 20000 ? jsonResponse({ stocks: makeStocks(5000) }) : undefined,
    );
    pick(select(), '20000');
    await waitFor(() => expect(text()).toContain('5,000 stocks'));
  });
});

describe('Stocks setting in the address', () => {
  it('Shared link', async () => {
    await open('/?stocks=5000');
    await openSettings(h.container);
    expect(select().value).toBe('5000');
    expect(text()).toContain('5,000 stocks');
    expect(urls()[0]).toMatch(/count=5000$/);
  });

  for (const [path, expected] of [
    ['/?stocks=7&view=watchlist', '/?view=watchlist'],
    ['/?stocks=abc', '/'],
    ['/?stocks=1000&stocks=5000', '/'],
  ] as const) {
    it(`Unusable value ${path} is removed, the rest kept`, async () => {
      await open(path, <Markets />);
      await openSettings(h.container);
      await waitFor(() => expect(address()).toBe(expected));
      expect(select().value).toBe('151');
      expect(urls().every((u) => u.endsWith('count=151'))).toBe(true);
    });
  }
});

describe('Pause and resume', () => {
  async function live() {
    await open();
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    return configs().length;
  }

  it('Pause sends paused true and the button reads Resume; Resume sends false', async () => {
    const before = await live();
    click(button('Pause'));
    await Promise.resolve();
    expect(configs().slice(before)).toEqual([
      {
        type: 'config',
        tickRate: 10,
        paused: true,
        rowsPerTick: 20,
        breadth: 151,
        rankBy: 'price',
        rankCount: 0,
        summary: 151,
      },
    ]);
    expect(button('Resume')).toBeDefined();
    expect(q('[role="status"]')?.textContent).toContain('Live');
    click(button('Resume'));
    await Promise.resolve();
    expect(configs().at(-1)).toMatchObject({ paused: false });
    expect(button('Pause')).toBeDefined();
  });

  it('Resume uses the solid accent fill with no hover, disabled or opacity leftovers', async () => {
    await live();
    click(button('Pause'));
    const classes = button('Resume').className.split(/\s+/);
    expect(classes).toContain('bg-primary');
    expect(classes).toContain('text-primary-foreground');
    expect(classes).toContain('hover:bg-primary');
    expect(classes).not.toContain('hover:bg-primary/80');
    expect(classes).not.toContain('disabled:opacity-50');
    expect(classes.some((c) => /^opacity-/.test(c))).toBe(false);
  });

  it('keeps one width for both labels', async () => {
    await live();
    const width = (b: HTMLElement) => b.className.match(/\bw-\S+/)?.[0];
    const pause = width(button('Pause'));
    click(button('Pause'));
    expect(width(button('Resume'))).toBe(pause);
  });

  it('Leaving Markets resumes and turns breadth off; coming back reads Pause', async () => {
    await live();
    click(button('Pause'));
    await Promise.resolve();
    act(() => h.root.render(<div />));
    await Promise.resolve();
    expect(configs().at(-1)).toMatchObject({ paused: false, breadth: 0 });
    expect(h.market.socket.getPaused()).toBe(false);
    await h.render(<Markets />);
    expect(button('Pause')).toBeDefined();
  });

  it('Pause survives a reconnect', async () => {
    await live();
    click(button('Pause'));
    await Promise.resolve();
    vi.useFakeTimers();
    act(() => FakeSocket.last.serverClose());
    act(() => {
      vi.advanceTimersByTime(600);
    });
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    vi.useRealTimers();
    expect(FakeSocket.last.sent[0]).toMatchObject({ type: 'config', paused: true });
    expect(button('Resume')).toBeDefined();
  });
});

describe('Rows per tick', () => {
  const group = () => all('[aria-labelledby="rows-per-tick-label"] button');
  const pressed = () => group().filter((b) => b.getAttribute('aria-pressed') === 'true');

  it('Default 20: its first config has rowsPerTick 20', async () => {
    await open();
    await openSettings(h.container);
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    expect(group().map((b) => b.textContent)).toEqual(['5%', '20%', '50%']);
    expect(pressed().map((b) => b.textContent)).toEqual(['20%']);
    expect(configs()[0]).toMatchObject({ rowsPerTick: 20 });
  });

  it('Pick 50 %: one config', async () => {
    await open();
    await openSettings(h.container);
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    const before = configs().length;
    click(button('50%'));
    await Promise.resolve();
    expect(configs().slice(before)).toEqual([
      {
        type: 'config',
        tickRate: 10,
        paused: false,
        rowsPerTick: 50,
        breadth: 151,
        rankBy: 'price',
        rankCount: 0,
        summary: 151,
      },
    ]);
    expect(pressed().map((b) => b.textContent)).toEqual(['50%']);
  });

  it('is kept across screens', async () => {
    await open();
    await openSettings(h.container);
    click(button('5%'));
    act(() => h.root.render(<div />));
    await h.render(<Markets />);
    await openSettings(h.container);
    expect(pressed().map((b) => b.textContent)).toEqual(['5%']);
  });

  it('Keyboard: the right arrow moves focus to 50 %, which then selects', async () => {
    await open();
    await openSettings(h.container);
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    act(() => button('20%').focus());
    act(() => {
      button('20%').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
      );
    });
    await waitFor(() => expect(document.activeElement).toBe(button('50%')));
    click(document.activeElement);
    expect(pressed().map((b) => b.textContent)).toEqual(['50%']);
  });
});

describe('Breadth gauge', () => {
  const breadth = (extra: Record<string, unknown> = {}) => ({
    type: 'breadth',
    count: 1000,
    advancing: 520,
    declining: 410,
    unchanged: 70,
    ts: 1,
    ...extra,
  });
  const strip = () => q('section[aria-label="Market summary"]');
  const breadthText = () => strip()?.querySelector('section')?.textContent;

  it('asks for the list size when live, and for the new size when it changes', async () => {
    await open('/?stocks=1000');
    await openSettings(h.container);
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    expect(configs()[0]).toMatchObject({ breadth: 1000 });
    pick(select(), '20000');
    await Promise.resolve();
    expect(configs().at(-1)).toMatchObject({ breadth: 20000 });
  });

  it('shows dashes before the first one, then the share and the counts', async () => {
    await open('/?stocks=1000');
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    expect(breadthText()).toBe('Breadth— up▲ — · ▼ — · — flat');
    act(() => FakeSocket.last.receive(breadth({ advancing: 1120, declining: 3, count: 1200 })));
    // a breadth of another size than the setting is ignored
    expect(breadthText()).toBe('Breadth— up▲ — · ▼ — · — flat');
    act(() => FakeSocket.last.receive(breadth()));
    expect(breadthText()).toBe('Breadth52% up▲ 520 · ▼ 410 · 70 flat');
  });

  it('keeps the last counts when the connection drops', async () => {
    await open('/?stocks=1000');
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    act(() => FakeSocket.last.receive(breadth()));
    act(() => FakeSocket.last.serverClose());
    expect(breadthText()).toBe('Breadth52% up▲ 520 · ▼ 410 · 70 flat');
  });

  it('shows dashes against a server that never sends breadth', async () => {
    await open();
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    expect(breadthText()).toBe('Breadth— up▲ — · ▼ — · — flat');
    expect(text()).toContain('151 stocks');
  });

  it('is off when Markets is left: a config with breadth 0, no strip', async () => {
    await open('/?stocks=1000');
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    act(() => h.root.render(<div />));
    await Promise.resolve();
    expect(configs().at(-1)).toMatchObject({ breadth: 0, summary: 0 });
    expect(strip()).toBeNull();
  });

  it('is not a live region, and the pills are gone', async () => {
    await open();
    expect(strip()?.querySelector('[aria-live], [role="status"]')).toBeNull();
    expect(q('[data-slot="breadth-pills"]')).toBeNull();
  });

  it('renders alone from the latest breadth', async () => {
    await h.render(<SummaryStrip stockCount={151} nameOf={() => undefined} />);
    expect(text()).toContain('— up');
  });
});

describe('Stats readout', () => {
  const FAKE = [
    'setInterval',
    'clearInterval',
    'requestAnimationFrame',
    'cancelAnimationFrame',
  ] as const;
  const values = () => all('dl dd').map((d) => d.textContent);
  const labels = () => all('dl dt').map((d) => d.textContent);

  it('shows dashes until the first second has passed, then four values', async () => {
    vi.useFakeTimers({ toFake: [...FAKE] });
    await h.render(<StatsReadout />);
    expect(labels()).toEqual(['fps', 'p95', 'cells/s', 'msg/s']);
    expect(values()).toEqual(['—', '—', '—', '—']);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    const [fps, p95, cells, messages] = values();
    expect(Number(fps?.replace(/,/g, ''))).toBeGreaterThan(0);
    expect(p95).toMatch(/^\d+\.\d ms$/);
    expect(cells).toBe('0');
    expect(messages).toBe('0');
  });

  it('counts three cells per updated row and every message of the last second', async () => {
    vi.useFakeTimers({ toFake: [...FAKE] });
    const symbols = Array.from({ length: 40 }, (_, i) => `S${String(i).padStart(4, '0')}`);
    await h.render(
      <>
        <StatsReadout />
        <Readers symbols={symbols} />
      </>,
    );
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    act(() => {
      FakeSocket.last.receive({
        type: 'quotes',
        seq: 1,
        quotes: symbols.map((symbol) => ({
          symbol,
          price: 10,
          change: 1,
          changePercent: 1,
          ts: 5,
        })),
      });
      for (let i = 0; i < 6; i++) FakeSocket.last.receive({ type: 'heartbeat', ts: i });
    });
    h.frame();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(values()[2]).toBe('120');
    expect(values()[3]).toBe('8'); // hello, quotes and 6 heartbeats
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(values()[2]).toBe('0'); // nothing updated in the second after
  });

  it('reads 0 cells/s while paused', async () => {
    vi.useFakeTimers({ toFake: [...FAKE] });
    await h.render(<StatsReadout />);
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    h.market.socket.setPaused(true);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(values()[2]).toBe('0');
    expect(Number(values()[3])).toBeLessThanOrEqual(1);
  });

  it('is not a live region', async () => {
    await h.render(<StatsReadout />);
    expect(q('[aria-live], [role="status"], [role="alert"]')).toBeNull();
  });

  it('refreshing it renders nothing in the list', async () => {
    vi.useFakeTimers({ toFake: [...FAKE] }); // timeouts stay real, so waitFor still works
    await open();
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    expect(q('a[href^="/stocks/"]')).not.toBeNull(); // a row is on screen
    const renders: string[] = [];
    setRenderProbe((component, key) => renders.push(`${component}:${key}`));
    for (let i = 0; i < 3; i++) {
      act(() => {
        vi.advanceTimersByTime(1000);
      });
    }
    expect(values()[0]).not.toBe('—'); // it did refresh
    expect(renders).toEqual([]);
  });
});

describe('A breadth message renders no quote component', () => {
  it('receiving one records no render of any probed component', async () => {
    await open('/?stocks=1000');
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    const renders: string[] = [];
    setRenderProbe((component, key) => renders.push(`${component}:${key}`));
    // Control: a quote does render the cell that shows it, so an empty list below means something.
    const symbol = q('a[href^="/stocks/"]')?.getAttribute('href')?.split(/[/?]/)[2] ?? '';
    expect(symbol).not.toBe('');
    act(() =>
      FakeSocket.last.receive({
        type: 'quotes',
        seq: 1,
        quotes: [{ symbol, price: 321.5, change: 1, changePercent: 1, ts: 1e12 }],
      }),
    );
    h.frame();
    expect(renders.some((r) => r.startsWith(`PriceValue:${symbol}`))).toBe(true);
    renders.length = 0;
    act(() =>
      FakeSocket.last.receive({
        type: 'breadth',
        count: 1000,
        advancing: 520,
        declining: 410,
        unchanged: 70,
        ts: 1,
      }),
    );
    h.frame();
    expect(q('section[aria-label="Market summary"]')?.textContent).toContain('520');
    expect(renders).toEqual([]);
  });
});

describe('The stock count follows the user between screens', () => {
  it('rows link with stocks for a non-default count, and without it for the default', async () => {
    await open('/?stocks=5000');
    await openSettings(h.container);
    expect(q('a[href^="/stocks/"]')?.getAttribute('href')).toMatch(
      /^\/stocks\/[A-Z0-9]+\?stocks=5000$/,
    );
    pick(select(), '151');
    await waitFor(() => expect(text()).toContain('151 stocks'));
    await waitFor(() =>
      expect(q('a[href^="/stocks/"]')?.getAttribute('href')).toBe('/stocks/AAPL'),
    );
  });

  it('phone cards carry it too', async () => {
    setViewport(375, 812);
    await open('/?stocks=1000');
    expect(q('li a[href^="/stocks/"]')?.getAttribute('href')).toMatch(/\?stocks=1000$/);
  });

  it('the stock page shows a stock of that count without the list, and links back with it', async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = String(input);
      const summary = summaryResponse(url, makeStocks(20_000));
      if (summary) return summary;
      // A history that fails: a 404 would mean the stock does not exist.
      if (url.includes('/history'))
        return jsonResponse({ code: 'internal_error', message: 'x' }, 500);
      const count = Number(/count=(\d+)/.exec(url)?.[1] ?? 151);
      return jsonResponse({ stocks: makeStocks(count) });
    });
    window.history.replaceState(null, '', '/stocks/S4999?stocks=5000');
    await h.render(<App />);
    act(() => FakeSocket.last.hello());
    await waitFor(() => expect(q('h1')?.textContent).toBe('Company 4999'));
    expect(urls().some((u) => /\/api\/stocks(\?|$)/.test(u))).toBe(false);
    expect(
      all('a')
        .find((a) => a.textContent === 'Markets')
        ?.getAttribute('href'),
    ).toBe('/?stocks=5000');
  });

  it('Stock outside the count: the page shows it, and links back to the default count', async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = String(input);
      const summary = summaryResponse(url, makeStocks(20_000));
      if (summary) return summary;
      if (url.includes('/history'))
        return jsonResponse({ code: 'internal_error', message: 'x' }, 500);
      return jsonResponse({ stocks: makeStocks(151) });
    });
    window.history.replaceState(null, '', '/stocks/S4999');
    await h.render(<App />);
    await waitFor(() => expect(q('h1')?.textContent).toBe('Company 4999'));
    expect(text()).not.toContain('No stock called');
    expect(
      all('a')
        .find((a) => a.textContent === 'Markets')
        ?.getAttribute('href'),
    ).toBe('/');
  });

  it('the range keeps stocks in the address', async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = String(input);
      const summary = summaryResponse(url, makeStocks(20_000));
      if (summary) return summary;
      // A history that fails: a 404 would mean the stock does not exist.
      if (url.includes('/history'))
        return jsonResponse({ code: 'internal_error', message: 'x' }, 500);
      return jsonResponse({ stocks: makeStocks(Number(/count=(\d+)/.exec(url)?.[1] ?? 151)) });
    });
    window.history.replaceState(null, '', '/stocks/AAPL?stocks=5000&range=1W');
    await h.render(<App />);
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
    expect(address()).toBe('/stocks/AAPL?stocks=5000&range=1W');
  });
});

describe('Saved stocks outside the chosen stock count', () => {
  it('are hidden and kept, and shown again when the count holds them', async () => {
    const storage = memoryStorage({
      [WATCHLIST_KEY]: JSON.stringify({ symbols: ['AAPL', 'S4999'] }),
    });
    h.cleanup();
    h = createHarness({ storage, rowsPerTick: 20 });
    await open('/?view=watchlist&stocks=1000');
    await openSettings(h.container);
    const tab = () =>
      all('[role="tab"]').find((t) => t.textContent?.startsWith('Watchlist'))?.textContent;
    expect(tab()).toBe('Watchlist 1');
    expect(q('li a, tbody a')?.getAttribute('href')).toContain('/stocks/AAPL');
    expect(JSON.parse(storage.data.get(WATCHLIST_KEY) as string).symbols).toEqual([
      'AAPL',
      'S4999',
    ]);
    pick(select(), '5000');
    await waitFor(() => expect(tab()).toBe('Watchlist 2'));
  });
});

// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setRenderProbe } from '@/lib/renderProbe.ts';
import { FakeSocket } from '@/market/fakeSocket.ts';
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
import { WATCHLIST_KEY } from '@/watchlist/store.ts';
import { Markets } from './Markets.tsx';

// stock-list "Sort" with a price sort: the rows follow the server's `rank`.

let h: Harness;

const STOCKS = makeStocks(151); // AAPL, S0001 ... S0150
const ALL = STOCKS.map((s) => s.symbol);
/** A fixed order unlike symbol order: position i holds the stock (i * 37) mod 151. */
const SHUFFLED = ALL.map((_, i) => ALL[(i * 37) % ALL.length] as string);

const q = <T extends Element>(selector: string) => h.container.querySelector<T>(selector);
const all = (selector: string) => [...h.container.querySelectorAll(selector)];
const text = () => h.container.textContent ?? '';
const click = (el: Element | undefined | null) => act(() => (el as HTMLElement).click());
const header = (name: string) =>
  all('th').find((th) => th.textContent?.trim() === name) as HTMLElement;
const pressHeader = (name: string) => click(header(name).querySelector('button'));
const button = (name: string) =>
  all('button').find((b) => b.textContent?.trim() === name) as HTMLButtonElement;
/** The symbols of the rows in the page (the first screen and a little more), top to bottom. */
const rowSymbols = () =>
  all('tbody tr[aria-rowindex] td:first-child .truncate:first-child, li .truncate:first-child').map(
    (e) => e.textContent,
  );
const configs = () => FakeSocket.last.sent.filter((m) => m.type === 'config');

function rank(by: string, symbols: readonly string[] = SHUFFLED, count = symbols.length) {
  return { type: 'rank', by, count, symbols, ts: 1_797_517_805_000 };
}
const receive = (message: unknown) => act(() => FakeSocket.last.receive(message));
/** The first rows of `order` as the page shows them. */
const top = (order: readonly string[]) => order.slice(0, rowSymbols().length);

function setViewport(width: number, height = 800) {
  (window as unknown as { happyDOM: { setViewport: (v: object) => void } }).happyDOM.setViewport({
    width,
    height,
  });
}

async function open(options: { saved?: string[]; path?: string } = {}) {
  h.cleanup();
  h = createHarness({
    rowsPerTick: 20,
    storage: memoryStorage(
      options.saved ? { [WATCHLIST_KEY]: JSON.stringify({ symbols: options.saved }) } : {},
    ),
  });
  window.history.replaceState(null, '', options.path ?? '/');
  await h.render(<Markets />);
  await waitFor(() => expect(q('tbody tr[aria-rowindex], ul li')).not.toBeNull());
  act(() => FakeSocket.last.hello({ tickRate: 10 }));
}

beforeEach(() => {
  stubBoxSize();
  setViewport(1280);
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => jsonResponse({ stocks: STOCKS })),
  );
  h = createHarness({ rowsPerTick: 20 });
});

afterEach(() => {
  vi.restoreAllMocks();
  setRenderProbe(null);
  h.cleanup();
  vi.unstubAllGlobals();
});

describe('Price columns', () => {
  it('the Price, Change and Change % headers are buttons, and none has aria-sort', async () => {
    await open();
    for (const name of ['Price', 'Change', 'Change %']) {
      expect(header(name).querySelector('button')).not.toBeNull();
      expect(header(name).getAttribute('aria-sort')).toBeNull();
    }
  });
});

describe('Sort by price', () => {
  it('first press high to low, second low to high, following the latest rank', async () => {
    await open();
    pressHeader('Price');
    expect(header('Price').getAttribute('aria-sort')).toBe('descending');
    expect(header('Symbol').getAttribute('aria-sort')).toBeNull();
    receive(rank('price'));
    expect(rowSymbols()).toEqual(top([...SHUFFLED].reverse()));
    pressHeader('Price');
    expect(header('Price').getAttribute('aria-sort')).toBe('ascending');
    expect(rowSymbols()).toEqual(top(SHUFFLED));
  });

  it('asks the server for a rank by the key over the list size, in one config', async () => {
    await open();
    await act(async () => pressHeader('Change'));
    expect(configs().at(-1)).toEqual({
      type: 'config',
      tickRate: 10,
      paused: false,
      rowsPerTick: 20,
      breadth: 151,
      rankBy: 'change',
      rankCount: 151,
      summary: 151,
    });
    await act(async () => pressHeader('Change %'));
    expect(configs().at(-1)).toMatchObject({ rankBy: 'changePercent', rankCount: 151 });
  });

  it('asks over the new size when the stock count changes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: unknown) => {
        const count = Number(/count=(\d+)/.exec(String(input))?.[1] ?? 151);
        return jsonResponse({ stocks: makeStocks(count) });
      }),
    );
    await open();
    await act(async () => pressHeader('Price'));
    await openSettings(h.container);
    const select = document.querySelector<HTMLSelectElement>('#stock-count') as HTMLSelectElement;
    await act(async () => {
      select.value = '1000';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await waitFor(() => expect(configs().at(-1)).toMatchObject({ rankCount: 1000 }));
  });

  it('text headers keep A to Z on the first press after a price sort', async () => {
    await open();
    pressHeader('Price');
    pressHeader('Sector');
    expect(header('Sector').getAttribute('aria-sort')).toBe('ascending');
  });
});

describe('Rows follow a new order', () => {
  it('AAPL leaves the first row, and the last stock of the new rank takes it', async () => {
    await open();
    pressHeader('Change %');
    const aaplLast = [...ALL.filter((s) => s !== 'AAPL'), 'AAPL'];
    receive(rank('changePercent', aaplLast));
    expect(rowSymbols()[0]).toBe('AAPL');
    receive(rank('changePercent', SHUFFLED));
    expect(rowSymbols()[0]).not.toBe('AAPL');
    expect(rowSymbols()[0]).toBe(SHUFFLED.at(-1));
  });

  it('a new order re-renders no price cell', async () => {
    await open();
    pressHeader('Price');
    receive(rank('price'));
    const renders: string[] = [];
    setRenderProbe((component, key) => renders.push(`${component}:${key}`));
    // The two stocks of the first two rows swap places; every row on screen stays mounted.
    const swapped = [...SHUFFLED.slice(0, -2), SHUFFLED.at(-1), SHUFFLED.at(-2)] as string[];
    receive(rank('price', swapped));
    h.frame();
    expect(rowSymbols()).toEqual(top([...swapped].reverse()));
    expect(rowSymbols().slice(0, 2)).toEqual([SHUFFLED.at(-2), SHUFFLED.at(-1)]);
    expect(renders.filter((r) => /^(PriceValue|ChangeValue|PercentValue):/.test(r))).toEqual([]);
  });
});

describe('Price sort on a phone', () => {
  it('"Change %, high to low" makes the cards follow the rank, reversed', async () => {
    setViewport(375, 812);
    await open();
    const select = q<HTMLSelectElement>('select[aria-label="Sort stocks"]') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual([
      'Symbol, A to Z',
      'Symbol, Z to A',
      'Sector, A to Z',
      'Sector, Z to A',
      'Price, high to low',
      'Price, low to high',
      'Change, high to low',
      'Change, low to high',
      'Change %, high to low',
      'Change %, low to high',
      'Volume, high to low',
      'Volume, low to high',
      'Market cap, high to low',
      'Market cap, low to high',
    ]);
    act(() => {
      select.value = 'changePercent-desc';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await Promise.resolve();
    expect(configs().at(-1)).toMatchObject({ rankBy: 'changePercent', rankCount: 151 });
    receive(rank('changePercent'));
    expect(rowSymbols()).toEqual(top([...SHUFFLED].reverse()));
    expect(select.value).toBe('changePercent-desc');
  });
});

describe('Price sort with search and the watchlist view', () => {
  it('a search shows the matching stocks, still in the rank order', async () => {
    await open();
    pressHeader('Price');
    receive(rank('price'));
    typeInto(q<HTMLInputElement>('#stock-search') as HTMLInputElement, 'inc');
    await waitFor(() => expect(text()).toContain('1 of 151 stocks'));
    expect(rowSymbols()).toEqual(['AAPL']); // "Apple Inc." is the one name with "inc"
    typeInto(q<HTMLInputElement>('#stock-search') as HTMLInputElement, 'company 1');
    // "Company 1", "Company 10" to "Company 19" and "Company 100" to "Company 150".
    const matching = [...SHUFFLED].reverse().filter((s) => /^S(0001|001\d|01\d\d)$/.test(s));
    await waitFor(() => expect(rowSymbols()).toEqual(top(matching)));
  });

  it('the watchlist view shows the saved stocks in the rank order', async () => {
    const saved = ['S0005', 'AAPL', 'S0100', 'S0042'];
    await open({ saved, path: '/?view=watchlist' });
    pressHeader('Price');
    receive(rank('price'));
    const expected = [...SHUFFLED].reverse().filter((s) => saved.includes(s));
    expect(rowSymbols()).toEqual(expected);
  });
});

describe('Order held while paused or offline', () => {
  it('pausing keeps the rows where they are until a new rank arrives', async () => {
    await open();
    pressHeader('Price');
    receive(rank('price'));
    const before = rowSymbols();
    await act(async () => click(button('Pause')));
    expect(configs().at(-1)).toMatchObject({ paused: true, rankCount: 151 });
    expect(rowSymbols()).toEqual(before);
    await act(async () => click(button('Resume')));
    expect(rowSymbols()).toEqual(before);
    receive(rank('price', [...SHUFFLED].reverse()));
    expect(rowSymbols()).toEqual(top(SHUFFLED));
  });

  it('a dropped connection keeps the order; after the reconnect the rank settings are sent', async () => {
    await open();
    pressHeader('Price');
    receive(rank('price'));
    const before = rowSymbols();
    act(() => FakeSocket.last.serverClose());
    expect(rowSymbols()).toEqual(before);
    h.setOnline(false);
    expect(rowSymbols()).toEqual(before);
    h.setOnline(true);
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    expect(configs()).toEqual([expect.objectContaining({ rankBy: 'price', rankCount: 151 })]);
    expect(rowSymbols()).toEqual(before);
  });
});

describe('Before the first order', () => {
  it('pressing Change keeps the symbol order until a rank by change arrives', async () => {
    await open();
    const before = rowSymbols();
    expect(before[0]).toBe('AAPL');
    pressHeader('Change');
    expect(header('Change').getAttribute('aria-sort')).toBe('descending');
    expect(rowSymbols()).toEqual(before);
    receive(rank('change'));
    expect(rowSymbols()).toEqual(top([...SHUFFLED].reverse()));
  });

  it('switching from Price to Change keeps the price order until the change rank arrives', async () => {
    await open();
    pressHeader('Price');
    receive(rank('price'));
    const byPrice = rowSymbols();
    pressHeader('Change');
    expect(rowSymbols()).toEqual(byPrice);
    receive(rank('price')); // late, for the old key: ignored
    expect(rowSymbols()).toEqual(byPrice);
    const byChange = [...ALL].reverse(); // ascending change = Z to A; shown high to low = A to Z
    receive(rank('change', byChange));
    expect(rowSymbols()).toEqual(top(ALL));
  });

  it('from a sector sort, the rows keep the sector order', async () => {
    await open();
    pressHeader('Sector');
    const bySector = rowSymbols();
    pressHeader('Price');
    expect(rowSymbols()).toEqual(bySector);
  });
});

describe('Server sends no rank', () => {
  it('sorting by Price leaves the rows in symbol order and nothing breaks', async () => {
    await open();
    const before = rowSymbols();
    pressHeader('Price');
    pressHeader('Price');
    expect(header('Price').getAttribute('aria-sort')).toBe('ascending');
    expect(rowSymbols()).toEqual(before);
    expect(text()).toContain('151 stocks');
  });

  it('a rank whose symbols are fewer than its count is dropped and the rows stay', async () => {
    await open();
    pressHeader('Price');
    receive(rank('price', ['S0003', 'S0002', 'S0001'], 151));
    expect(rowSymbols()[0]).toBe('AAPL');
    expect(h.market.socket.getRank()).toBeNull();
  });
});

describe('Price sort leaves the server rank off elsewhere', () => {
  it('sorting by symbol again sets rankCount to 0', async () => {
    await open();
    await act(async () => pressHeader('Price'));
    expect(configs().at(-1)).toMatchObject({ rankCount: 151 });
    await act(async () => pressHeader('Symbol'));
    expect(configs().at(-1)).toMatchObject({ rankCount: 0 });
  });

  it('leaving the Markets screen sets rankCount to 0', async () => {
    await open();
    await act(async () => pressHeader('Change %'));
    receive(rank('changePercent'));
    await act(async () => h.root.render(<div />));
    expect(configs().at(-1)).toMatchObject({ rankCount: 0, breadth: 0 });
    expect(h.market.socket.getRank()).toBeNull();
  });

  it('a symbol or sector sort never asks for a rank', async () => {
    await open();
    await act(async () => pressHeader('Sector'));
    await act(async () => pressHeader('Symbol'));
    expect(configs().every((c) => c.rankCount === 0)).toBe(true);
  });
});

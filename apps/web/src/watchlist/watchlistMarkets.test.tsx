// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setRenderProbe } from '@/lib/renderProbe.ts';
import { FakeSocket } from '@/market/fakeSocket.ts';
import { Markets } from '@/screens/Markets.tsx';
import {
  createHarness,
  type Harness,
  jsonResponse,
  makeStocks,
  typeInto,
  waitFor,
} from '@/testing/harness.tsx';
import { memoryStorage } from '@/testing/memoryStorage.ts';
import { Announcer, resetAnnouncer } from './announcer.tsx';
import { WATCHLIST_KEY, WatchlistStore } from './store.ts';

const stocks = [
  { symbol: 'AAPL', name: 'Apple Inc.', sector: 'Technology' },
  { symbol: 'MSFT', name: 'Microsoft Corporation', sector: 'Technology' },
  { symbol: 'NVDA', name: 'NVIDIA Corporation', sector: 'Technology' },
  { symbol: 'JPM', name: 'JPMorgan Chase & Co.', sector: 'Financials' },
  { symbol: 'XOM', name: 'Exxon Mobil Corporation', sector: 'Energy' },
];

let h: Harness;
let fetchMock: ReturnType<typeof vi.fn>;

const text = () => h.container.textContent ?? '';
const q = <T extends Element>(selector: string) => h.container.querySelector<T>(selector);
const all = (selector: string) => [...h.container.querySelectorAll(selector)];
const click = (el: Element | undefined | null) => act(() => (el as HTMLElement).click());
const star = (symbol: string) => q<HTMLButtonElement>(`[data-watch-star="${symbol}"]`);
const tab = (name: string) =>
  all('[role="tab"]').find((t) => t.textContent?.startsWith(name)) as HTMLElement;
const rowSymbols = () =>
  all('tbody tr[aria-rowindex] td:first-child .truncate:first-child, li .truncate:first-child').map(
    (e) => e.textContent,
  );
const searchBox = () => {
  const input = q<HTMLInputElement>('input');
  if (!input) throw new Error('no search box');
  return input;
};
const pressed = (symbol: string) => star(symbol)?.getAttribute('aria-pressed');
const live = () => q('[data-announcer]')?.textContent;

function setViewport(width: number, height = 800) {
  (window as unknown as { happyDOM: { setViewport: (v: object) => void } }).happyDOM.setViewport({
    width,
    height,
  });
}

async function open(
  options: { path?: string; saved?: unknown[]; data?: unknown; storage?: Harness['storage'] } = {},
) {
  window.history.replaceState(null, '', options.path ?? '/');
  h.cleanup();
  const storage =
    options.storage === undefined
      ? memoryStorage(
          options.saved ? { [WATCHLIST_KEY]: JSON.stringify({ symbols: options.saved }) } : {},
        )
      : options.storage;
  h = createHarness({ storage });
  fetchMock.mockImplementation(async () => jsonResponse(options.data ?? { stocks }));
  await h.render(
    <>
      <Markets />
      <Announcer />
    </>,
  );
  await waitFor(() =>
    expect(q('tbody tr[aria-rowindex], ul li, [data-slot="empty"]')).not.toBeNull(),
  );
}

beforeEach(() => {
  resetAnnouncer();
  setViewport(1280);
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  h = createHarness();
});

afterEach(() => {
  setRenderProbe(null);
  h.cleanup();
  vi.unstubAllGlobals();
});

describe('Stars in the list', () => {
  it('desktop: a hidden Watchlist header and a star in every row', async () => {
    await open();
    const headers = all('thead th').map((th) => th.textContent?.trim());
    expect(headers).toEqual(['Symbol', 'Sector', 'Price', 'Change', 'Change %', 'Watchlist']);
    expect(all('thead th:last-child .sr-only')).toHaveLength(1);
    expect(all('tbody tr[aria-rowindex]')).toHaveLength(5);
    expect(all('tbody tr[aria-rowindex] button[data-watch-star]')).toHaveLength(5);
  });

  it('add from a row: pressed, count 1, the address stays', async () => {
    await open();
    expect(tab('Watchlist').textContent).toBe('Watchlist 0');
    click(star('AAPL'));
    expect(pressed('AAPL')).toBe('true');
    expect(tab('Watchlist').textContent).toBe('Watchlist 1');
    expect(window.location.pathname + window.location.search).toBe('/');
  });

  it('remove from a row', async () => {
    await open({ saved: ['AAPL'] });
    expect(pressed('AAPL')).toBe('true');
    click(star('AAPL'));
    expect(pressed('AAPL')).toBe('false');
    expect(tab('Watchlist').textContent).toBe('Watchlist 0');
  });

  it('the star is outside the link and does not open the page', async () => {
    await open();
    const link = q('a[href="/stocks/AAPL"]');
    expect(link?.contains(star('AAPL'))).toBe(false);
    expect(star('AAPL')?.closest('a')).toBeNull();
    click(star('AAPL'));
    expect(window.location.pathname).toBe('/');
  });

  it('phone: a star at the end of each card, outside the link', async () => {
    setViewport(375, 812);
    await open();
    const card = q('li');
    expect(card?.lastElementChild?.querySelector('[data-watch-star]')).not.toBeNull();
    click(star('MSFT'));
    expect(pressed('MSFT')).toBe('true');
    expect(window.location.pathname).toBe('/');
    expect(star('MSFT')?.closest('a')).toBeNull();
  });

  it('name and state: always "Watch SYMBOL", aria-pressed says the state', async () => {
    await open({ saved: ['AAPL'] });
    expect(star('AAPL')?.getAttribute('aria-label')).toBe('Watch AAPL');
    expect(pressed('AAPL')).toBe('true');
    expect(star('MSFT')?.getAttribute('aria-label')).toBe('Watch MSFT');
    expect(pressed('MSFT')).toBe('false');
    click(star('AAPL'));
    expect(star('AAPL')?.getAttribute('aria-label')).toBe('Watch AAPL');
  });

  it('the star is a button of type button, 40 px', async () => {
    await open();
    expect(star('AAPL')?.tagName).toBe('BUTTON');
    expect(star('AAPL')?.getAttribute('type')).toBe('button');
    expect(star('AAPL')?.className).toContain('size-10');
  });
});

describe('Each change is announced', () => {
  it('added, then removed, then the same again', async () => {
    await open();
    click(star('AAPL'));
    await waitFor(() => expect(live()).toBe('AAPL added to your watchlist.'));
    click(star('AAPL'));
    await waitFor(() => expect(live()).toBe('AAPL removed from your watchlist.'));
    click(star('AAPL'));
    await waitFor(() => expect(live()).toBe('AAPL added to your watchlist.'));
  });

  it('pressing the same star twice clears between the two', async () => {
    await open();
    const seen: string[] = [];
    const status = q('[data-announcer]') as HTMLElement;
    const observer = new MutationObserver(() => seen.push(status.textContent ?? ''));
    observer.observe(status, { childList: true, characterData: true, subtree: true });
    click(star('AAPL'));
    await waitFor(() => expect(live()).toBe('AAPL added to your watchlist.'));
    click(star('AAPL'));
    await waitFor(() => expect(live()).toBe('AAPL removed from your watchlist.'));
    observer.disconnect();
    expect(seen).toContain('');
  });

  it('is polite and not announced for another tab', async () => {
    await open();
    expect(q('[data-announcer]')?.getAttribute('aria-live')).toBe('polite');
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: WATCHLIST_KEY,
          newValue: JSON.stringify({ symbols: ['AAPL'] }),
        }),
      );
    });
    expect(pressed('AAPL')).toBe('true');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(live()).toBe('');
  });
});

describe('A toggle re-renders only its star and the count', () => {
  it('in the All view', async () => {
    await open({ data: { stocks: makeStocks(20) } });
    const renders: string[] = [];
    setRenderProbe((component, key) => renders.push(component + (key ? `:${key}` : '')));
    click(star('AAPL'));
    expect(renders.sort()).toEqual(['WatchStar:AAPL', 'WatchlistCount']);
  });
});

describe('Saved data on start', () => {
  it('not JSON: rows, no star pressed, count 0', async () => {
    await open({ storage: memoryStorage({ [WATCHLIST_KEY]: '{not json' }) });
    expect(rowSymbols()).toHaveLength(5);
    expect(all('[aria-pressed="true"]')).toHaveLength(0);
    expect(tab('Watchlist').textContent).toBe('Watchlist 0');
  });

  it('wrong shape', async () => {
    await open({ storage: memoryStorage({ [WATCHLIST_KEY]: '["AAPL"]' }) });
    expect(tab('Watchlist').textContent).toBe('Watchlist 0');
  });

  it('some entries invalid', async () => {
    await open({
      storage: memoryStorage({
        [WATCHLIST_KEY]: '{"symbols":["AAPL",42,"aapl","AAPL",null,"MSFT"],"note":"x"}',
      }),
    });
    expect(pressed('AAPL')).toBe('true');
    expect(pressed('MSFT')).toBe('true');
    expect(tab('Watchlist').textContent).toBe('Watchlist 2');
  });

  it('another version: not read and not touched', async () => {
    const storage = memoryStorage({ 'mini-trading-app:watchlist:v0': '{"symbols":["AAPL"]}' });
    await open({ storage });
    expect(all('[aria-pressed="true"]')).toHaveLength(0);
    expect(storage.data.get('mini-trading-app:watchlist:v0')).toBe('{"symbols":["AAPL"]}');
  });

  it('what is stored after a star', async () => {
    const storage = memoryStorage();
    await open({ storage });
    click(star('AAPL'));
    expect(storage.data.get(WATCHLIST_KEY)).toBe('{"symbols":["AAPL"]}');
  });
});

describe('Works without storage', () => {
  it('blocked: it works, and the Watchlist view says so', async () => {
    await open({ storage: null });
    click(star('AAPL'));
    expect(pressed('AAPL')).toBe('true');
    expect(tab('Watchlist').textContent).toBe('Watchlist 1');
    click(tab('Watchlist'));
    expect(rowSymbols()).toEqual(['AAPL']);
    expect(text()).toContain(
      "Your watchlist can't be saved in this browser. It lasts until you reload or close the page.",
    );
    expect(q('[role="alert"]')).toBeNull();
  });

  it('full: a write that throws shows the note after a star', async () => {
    await open({ storage: memoryStorage({}, { write: new Error('quota') }) });
    click(star('AAPL'));
    click(tab('Watchlist'));
    expect(rowSymbols()).toEqual(['AAPL']);
    expect(text()).toContain("Your watchlist can't be saved");
  });

  it('working: no note', async () => {
    await open();
    click(star('AAPL'));
    click(tab('Watchlist'));
    expect(text()).not.toContain("can't be saved");
  });

  it('the note is not shown in the All view', async () => {
    await open({ storage: null });
    expect(text()).not.toContain("can't be saved");
  });
});

describe('Other tabs follow', () => {
  it('shows a star made elsewhere, in the count and the view', async () => {
    await open({ path: '/?view=watchlist', saved: ['AAPL'] });
    expect(rowSymbols()).toEqual(['AAPL']);
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: WATCHLIST_KEY,
          newValue: JSON.stringify({ symbols: ['AAPL', 'MSFT'] }),
        }),
      );
    });
    expect(rowSymbols()).toEqual(['AAPL', 'MSFT']);
    expect(tab('Watchlist').textContent).toBe('Watchlist 2');
  });

  it('cleared elsewhere gives the empty watchlist', async () => {
    await open({ path: '/?view=watchlist', saved: ['AAPL'] });
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: null, newValue: null }));
    });
    expect(text()).toContain('Your watchlist is empty');
  });

  it('a damaged value gives an empty watchlist', async () => {
    await open({ saved: ['AAPL'] });
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: WATCHLIST_KEY, newValue: '{not json' }),
      );
    });
    expect(pressed('AAPL')).toBe('false');
    expect(tab('Watchlist').textContent).toBe('Watchlist 0');
  });
});

describe('The Watchlist view', () => {
  it('switch to the watchlist and back, replacing the entry', async () => {
    await open({ saved: ['AAPL', 'MSFT'] });
    const length = window.history.length;
    expect(q('[role="tablist"]')?.getAttribute('aria-label')).toBe('Stocks to show');
    click(tab('Watchlist'));
    expect(rowSymbols()).toEqual(['AAPL', 'MSFT']);
    expect(window.location.pathname + window.location.search).toBe('/?view=watchlist');
    expect(text()).toContain('2 stocks in your watchlist');
    click(tab('All'));
    expect(rowSymbols()).toHaveLength(5);
    expect(window.location.pathname + window.location.search).toBe('/');
    expect(window.history.length).toBe(length);
  });

  it('from the address', async () => {
    await open({ path: '/?view=watchlist', saved: ['AAPL'] });
    expect(tab('Watchlist').getAttribute('aria-selected')).toBe('true');
    expect(rowSymbols()).toEqual(['AAPL']);
    expect(text()).toContain('1 stock in your watchlist');
  });

  it('an unknown view is removed from the address', async () => {
    await open({ path: '/?view=nope' });
    await waitFor(() => expect(window.location.pathname + window.location.search).toBe('/'));
    expect(tab('All').getAttribute('aria-selected')).toBe('true');
    expect(rowSymbols()).toHaveLength(5);
  });

  it('a repeated view is unusable too, and other parameters stay', async () => {
    await open({ path: '/?view=watchlist&view=watchlist&x=1' });
    await waitFor(() => expect(window.location.search).toBe('?x=1'));
    expect(rowSymbols()).toHaveLength(5);
  });

  it('the arrow key moves selection to Watchlist', async () => {
    await open({ saved: ['AAPL'] });
    const all_ = tab('All');
    act(() => all_.focus());
    act(() => {
      all_.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    await waitFor(() => expect(tab('Watchlist').getAttribute('aria-selected')).toBe('true'));
    expect(rowSymbols()).toEqual(['AAPL']);
  });

  it('hidden symbols are not shown or counted, and stay saved', async () => {
    const storage = memoryStorage({
      [WATCHLIST_KEY]: JSON.stringify({ symbols: ['AAPL', 'ZZZZ'] }),
    });
    await open({ path: '/?view=watchlist', storage });
    expect(rowSymbols()).toEqual(['AAPL']);
    expect(tab('Watchlist').textContent).toBe('Watchlist 1');
    click(tab('All'));
    click(star('MSFT'));
    expect(JSON.parse(storage.data.get(WATCHLIST_KEY) ?? '').symbols).toEqual([
      'AAPL',
      'ZZZZ',
      'MSFT',
    ]);
  });

  it('a hidden symbol shows when the list holds it later', async () => {
    await open({ saved: ['AAPL', 'ZZZZ'], path: '/?view=watchlist' });
    expect(rowSymbols()).toEqual(['AAPL']);
    const next = [...stocks, { symbol: 'ZZZZ', name: 'Zed', sector: 'Energy' }];
    fetchMock.mockImplementation(async () => jsonResponse({ stocks: next }));
    await act(async () => {
      await h.queryClient.refetchQueries();
    });
    await waitFor(() => expect(rowSymbols()).toEqual(['AAPL', 'ZZZZ']));
    expect(tab('Watchlist').textContent).toBe('Watchlist 2');
  });
});

describe('Search and sort inside the watchlist', () => {
  const three = ['AAPL', 'MSFT', 'NVDA'];

  it('search matches only the watchlist', async () => {
    await open({ path: '/?view=watchlist', saved: three });
    typeInto(searchBox(), 'ms');
    await waitFor(() => expect(rowSymbols()).toEqual(['MSFT']));
    expect(text()).toContain('1 of 3 stocks in your watchlist');
  });

  it('no match', async () => {
    await open({ path: '/?view=watchlist', saved: ['AAPL'] });
    typeInto(searchBox(), 'zzz');
    await waitFor(() => expect(text()).toContain('No stocks match “zzz”'));
    expect(all('button').some((b) => b.textContent === 'Clear search')).toBe(true);
  });

  it('sort by sector twice', async () => {
    await open({ path: '/?view=watchlist', saved: ['AAPL', 'JPM'] });
    const header = () => all('thead th').find((th) => th.textContent?.includes('Sector'));
    click(header()?.querySelector('button'));
    click(header()?.querySelector('button'));
    expect(rowSymbols()).toEqual(['AAPL', 'JPM']);
    expect(header()?.getAttribute('aria-sort')).toBe('descending');
  });

  it('search and sort stay when switching', async () => {
    await open({ saved: ['AAPL'] });
    const header = () => all('thead th').find((th) => th.textContent?.includes('Sector'));
    click(header()?.querySelector('button'));
    click(header()?.querySelector('button'));
    typeInto(searchBox(), 'a');
    click(tab('Watchlist'));
    expect(q<HTMLInputElement>('input')?.value).toBe('a');
    expect(header()?.getAttribute('aria-sort')).toBe('descending');
  });
});

describe('Empty watchlist', () => {
  it('shows its message, 0 stocks, and Show all stocks goes to All', async () => {
    await open();
    click(tab('Watchlist'));
    expect(text()).toContain('Your watchlist is empty');
    expect(text()).toContain('Press the star next to a stock to add it here.');
    expect(text()).toContain('0 stocks in your watchlist');
    const empty = h.container.querySelector('[data-slot="empty"]');
    expect(empty?.className).toContain('border-line-outline');
    expect(empty?.className).toContain('border-dashed');
    click(all('button').find((b) => b.textContent === 'Show all stocks'));
    expect(tab('All').getAttribute('aria-selected')).toBe('true');
    expect(rowSymbols()).toHaveLength(5);
    expect(window.location.pathname + window.location.search).toBe('/');
  });

  it('even with search text', async () => {
    await open({ path: '/?view=watchlist' });
    typeInto(searchBox(), 'zzz');
    await waitFor(() => expect(text()).toContain('Your watchlist is empty'));
  });
});

describe('Removing in the Watchlist view', () => {
  const three = ['AAPL', 'MSFT', 'NVDA'];
  const pressFocused = (symbol: string) => {
    act(() => star(symbol)?.focus());
    click(star(symbol));
  };

  it('a middle row: focus goes to the next row star', async () => {
    await open({ path: '/?view=watchlist', saved: three });
    pressFocused('MSFT');
    expect(rowSymbols()).toEqual(['AAPL', 'NVDA']);
    expect(document.activeElement).toBe(star('NVDA'));
    expect(text()).toContain('2 stocks in your watchlist');
  });

  it('the last row: focus goes to the row above', async () => {
    await open({ path: '/?view=watchlist', saved: three });
    pressFocused('NVDA');
    expect(rowSymbols()).toEqual(['AAPL', 'MSFT']);
    expect(document.activeElement).toBe(star('MSFT'));
  });

  it('the only row: focus goes to Show all stocks', async () => {
    await open({ path: '/?view=watchlist', saved: ['AAPL'] });
    pressFocused('AAPL');
    expect(text()).toContain('Your watchlist is empty');
    expect(document.activeElement?.textContent).toBe('Show all stocks');
  });

  it('the last match of a search: focus goes to Clear search', async () => {
    await open({ path: '/?view=watchlist', saved: three });
    typeInto(searchBox(), 'ms');
    await waitFor(() => expect(rowSymbols()).toEqual(['MSFT']));
    pressFocused('MSFT');
    expect(text()).toContain('No stocks match “ms”');
    expect(document.activeElement?.textContent).toBe('Clear search');
    expect(text()).toContain('0 of 2 stocks in your watchlist');
  });

  it('an empty watchlist with search text reads 0 stocks', async () => {
    await open({ path: '/?view=watchlist' });
    typeInto(searchBox(), 'zzz');
    await waitFor(() => expect(text()).toContain('Your watchlist is empty'));
    expect(text()).toContain('0 stocks in your watchlist');
    expect(text()).not.toContain('0 of 0');
  });

  it('a removal without focus on the star moves no focus', async () => {
    await open({ path: '/?view=watchlist', saved: three });
    const before = document.activeElement;
    click(star('MSFT'));
    expect(document.activeElement).toBe(before);
  });

  it('a removal in All moves no focus', async () => {
    await open({ saved: three });
    act(() => star('MSFT')?.focus());
    click(star('MSFT'));
    expect(document.activeElement).toBe(star('MSFT'));
  });
});

describe('A toggle in the Watchlist view', () => {
  it('Markets does not render for a toggle in the All view', async () => {
    await open({ data: { stocks: makeStocks(20) } });
    const renders: string[] = [];
    setRenderProbe((component) => renders.push(component));
    click(star('AAPL'));
    expect(renders).not.toContain('StockList');
    expect(renders).not.toContain('StockRow');
  });
});

describe('The store is shared through the provider', () => {
  it('a store made by the test is the one the stars use', async () => {
    const store = new WatchlistStore(memoryStorage());
    h.cleanup();
    h = createHarness({ watchlist: store });
    fetchMock.mockImplementation(async () => jsonResponse({ stocks }));
    await h.render(<Markets />);
    await waitFor(() => expect(q('tbody tr[aria-rowindex]')).not.toBeNull());
    click(star('AAPL'));
    expect(store.has('AAPL')).toBe(true);
  });
});

describe('A long watchlist', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setViewport(1280, 920);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const top = this.tagName === 'TBODY' ? 200 : 0;
      return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top } as DOMRect;
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('subscribes only the first 24 rows of the watchlist', async () => {
    const list = makeStocks(300);
    const saved = list.slice(50, 250).map((s) => s.symbol);
    window.history.replaceState(null, '', '/?view=watchlist');
    h.cleanup();
    h = createHarness({
      storage: memoryStorage({ [WATCHLIST_KEY]: JSON.stringify({ symbols: saved }) }),
    });
    fetchMock.mockImplementation(async () => jsonResponse({ stocks: list }));
    act(() => FakeSocket.last.hello());
    await h.render(<Markets />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    const expected = [...saved].sort().slice(0, 24);
    const subscribes = FakeSocket.last.sent.filter((m) => m.type === 'subscribe');
    expect(subscribes).toEqual([{ type: 'subscribe', symbols: expected }]);
  });

  it('switching to Watchlist: within 150 ms exactly the saved symbols are subscribed', async () => {
    const list = makeStocks(151).map((s, i) =>
      i === 70
        ? { ...s, symbol: 'MSFT', name: 'Microsoft Corporation' }
        : i === 150
          ? { ...s, symbol: 'ZTS', name: 'Zoetis Inc.' }
          : s,
    );
    window.history.replaceState(null, '', '/');
    h.cleanup();
    h = createHarness({
      storage: memoryStorage({
        [WATCHLIST_KEY]: JSON.stringify({ symbols: ['AAPL', 'MSFT', 'ZTS'] }),
      }),
    });
    fetchMock.mockImplementation(async () => jsonResponse({ stocks: list }));
    act(() => FakeSocket.last.hello());
    await h.render(<Markets />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    const subscribed = () => {
      const set = new Set<string>();
      for (const m of FakeSocket.last.sent) {
        for (const symbol of (m.symbols as string[] | undefined) ?? []) {
          if (m.type === 'subscribe') set.add(symbol);
          if (m.type === 'unsubscribe') set.delete(symbol);
        }
      }
      return set;
    };
    expect(subscribed().size).toBe(24);
    const sentBefore = FakeSocket.last.sent.length;

    click(tab('Watchlist'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });

    expect([...subscribed()].sort()).toEqual(['AAPL', 'MSFT', 'ZTS']);
    const after = FakeSocket.last.sent.slice(sentBefore);
    expect(after.some((m) => m.type === 'unsubscribe')).toBe(true);
    expect(after.some((m) => m.type === 'subscribe')).toBe(true);
  });
});

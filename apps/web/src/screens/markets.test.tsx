// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setRenderProbe } from '@/lib/renderProbe.ts';
import { FakeSocket, quote } from '@/market/fakeSocket.ts';
import {
  createHarness,
  type Harness,
  jsonResponse,
  typeInto,
  waitFor,
} from '@/testing/harness.tsx';
import { stubBoxSize } from '@/testing/layout.ts';
import { openSettings, panel } from '@/testing/settings.ts';
import { Markets } from './Markets.tsx';

let h: Harness;
let fetchMock: ReturnType<typeof vi.fn>;

const text = () => h.container.textContent ?? '';
const q = <T extends Element>(selector: string) => h.container.querySelector<T>(selector);
const all = (selector: string) => [...h.container.querySelectorAll(selector)];
const button = (name: string) =>
  all('button').find((b) => b.textContent?.trim() === name) as HTMLButtonElement | undefined;
const rowSymbols = () =>
  all('tbody tr[aria-rowindex] td:first-child .truncate:first-child, li .truncate:first-child').map(
    (e) => e.textContent,
  );
const click = (el: Element | undefined | null) => act(() => (el as HTMLElement).click());

const stocks = [
  { symbol: 'MSFT', name: 'Microsoft Corporation', sector: 'Technology' },
  { symbol: 'AAPL', name: 'Apple Inc.', sector: 'Technology' },
  { symbol: 'MU', name: 'Micron Technology, Inc.', sector: 'Technology' },
  { symbol: 'JPM', name: 'JPMorgan Chase & Co.', sector: 'Financials' },
  { symbol: 'XOM', name: 'Exxon Mobil Corporation', sector: 'Energy' },
];

async function open(data: unknown = { stocks }) {
  fetchMock.mockImplementation(async () => jsonResponse(data));
  await h.render(<Markets />);
  await waitFor(() => expect(q('tbody tr[aria-rowindex], ul li')).not.toBeNull());
}

function setViewport(width: number, height = 800) {
  (window as unknown as { happyDOM: { setViewport: (v: object) => void } }).happyDOM.setViewport({
    width,
    height,
  });
}

beforeEach(() => {
  setViewport(1280);
  stubBoxSize();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  h = createHarness({ rowsPerTick: 20 }); // the app's default
});

afterEach(() => {
  vi.restoreAllMocks();
  setRenderProbe(null);
  h.cleanup();
  vi.unstubAllGlobals();
});

describe('Stocks come from the list', () => {
  it('shows the rows sorted by symbol and the count', async () => {
    await open();
    expect(rowSymbols()).toEqual(['AAPL', 'JPM', 'MSFT', 'MU', 'XOM']);
    expect(text()).toContain('5 stocks');
  });

  it('skips invalid entries and counts only the valid ones', async () => {
    await open({ stocks: [...stocks.slice(0, 2), { symbol: 'aapl', name: 'x', sector: 'y' }] });
    expect(text()).toContain('2 stocks');
    expect(text()).not.toContain('aapl');
  });

  it('an unusable response gives the load error', async () => {
    fetchMock.mockImplementation(async () => jsonResponse({ items: [] }));
    await h.render(<Markets />);
    await waitFor(() => expect(text()).toContain("Couldn't load the stock list"), 4000);
  });
});

describe('Loading state', () => {
  it('shows placeholders and a busy list, then the rows', async () => {
    let resolve: (r: Response) => void = () => {};
    fetchMock.mockImplementation(() => new Promise<Response>((r) => (resolve = r)));
    await h.render(<Markets />);
    expect(text()).toContain('Loading stocks');
    expect(q('[aria-busy="true"]')).not.toBeNull();
    expect(q('[data-testid="list-skeleton"]')).not.toBeNull();
    await act(async () => resolve(jsonResponse({ stocks })));
    await waitFor(() => expect(q('tbody tr[aria-rowindex]')).not.toBeNull());
    expect(q('[aria-busy="true"]')).toBeNull();
    expect(q('[data-testid="list-skeleton"]')).toBeNull();
  });
});

describe('List failed to load', () => {
  it('shows the error with the rest of the page working, then retries', async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse({ code: 'internal_error', message: 'x' }, 500),
    );
    await h.render(<Markets />);
    await waitFor(() => expect(text()).toContain("Couldn't load the stock list"), 4000);
    expect(button('Try again')).toBeDefined();
    act(() => FakeSocket.last.hello());
    expect(q('[role="status"]')?.textContent).toContain('Live');
    expect(q('input')).not.toBeNull();

    fetchMock.mockImplementation(async () => jsonResponse({ stocks }));
    click(button('Try again'));
    await waitFor(() => expect(q('tbody tr[aria-rowindex]')).not.toBeNull());
  });

  it('offline before the list ever loaded: banner and error', async () => {
    fetchMock.mockImplementation(async () => {
      throw new TypeError('Failed to fetch');
    });
    h.setOnline(false);
    await h.render(<Markets />);
    await waitFor(() => expect(text()).toContain("Couldn't load the stock list"), 4000);
    expect(text()).toContain("You're offline.");
  });
});

describe('Connection state is always visible', () => {
  it('shows the state word in a status element, and no simulated prices label', async () => {
    await open();
    expect(q('[role="status"]')?.textContent).toContain('Connecting');
    act(() => FakeSocket.last.hello());
    expect(q('[role="status"]')?.textContent).toContain('Live');
    expect(text()).not.toContain('Simulated prices');
  });
});

describe('Disconnected banners keep the last prices', () => {
  const priceTexts = () => all('tbody tr[aria-rowindex] td:nth-child(3)').map((e) => e.textContent);

  async function live() {
    await open();
    act(() => FakeSocket.last.hello());
    act(() =>
      FakeSocket.last.receive({
        type: 'snapshot',
        quotes: stocks.map((s, i) => quote(s.symbol, 100 + i, 1)),
      }),
    );
    h.frame();
    expect(priceTexts()).toContain('$100.00');
  }

  it('reconnecting, then live again', async () => {
    await live();
    const before = priceTexts();
    vi.useFakeTimers();
    act(() => FakeSocket.last.serverClose());
    expect(q('[role="status"]')?.textContent).toContain('Reconnecting');
    expect(text()).toContain('Reconnecting to live prices.');
    expect(priceTexts()).toEqual(before);
    act(() => {
      vi.advanceTimersByTime(600);
    });
    act(() => FakeSocket.last.hello());
    vi.useRealTimers();
    expect(text()).not.toContain('Reconnecting to live prices.');
    expect(q('[role="status"]')?.textContent).toContain('Live');
  });

  it('browser offline', async () => {
    await live();
    const before = priceTexts();
    h.setOnline(false);
    expect(q('[role="status"]')?.textContent).toContain('Offline');
    expect(text()).toContain("You're offline.");
    expect(priceTexts()).toEqual(before);
  });

  it('page out of date, with a Reload button', async () => {
    await live();
    act(() =>
      FakeSocket.last.receive({ type: 'error', code: 'unsupported_version', message: 'old' }),
    );
    expect(text()).toContain('This page is out of date.');
    expect(button('Reload')).toBeDefined();
  });
});

describe('A failure in the list does not take the page down', () => {
  it('contains a row error, then renders again', async () => {
    let broken = false;
    setRenderProbe((component) => {
      if (broken && component === 'StockRow') throw new Error('boom');
    });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await open();
    act(() => FakeSocket.last.hello());
    broken = true;
    typeInto(q<HTMLInputElement>('input') as HTMLInputElement, 'a'); // forces rows to render again
    await waitFor(() => expect(text()).toContain('The list stopped working'));
    expect(q('[role="status"]')?.textContent).toContain('Live');
    expect(q('input')).not.toBeNull();
    broken = false;
    click(button('Try again'));
    await waitFor(() => expect(q('tbody tr[aria-rowindex]')).not.toBeNull());
    spy.mockRestore();
  });
});

describe('Search', () => {
  const input = () => q<HTMLInputElement>('input') as HTMLInputElement;

  it('by symbol', async () => {
    await open();
    typeInto(input(), 'aapl');
    await waitFor(() => expect(text()).toContain('1 of 5 stocks'));
    expect(rowSymbols()).toEqual(['AAPL']);
  });

  it('by company name with surrounding spaces', async () => {
    await open();
    typeInto(input(), ' micro ');
    await waitFor(() => expect(rowSymbols()).toEqual(['MSFT', 'MU']));
    typeInto(input(), 'MICRON');
    await waitFor(() => expect(rowSymbols()).toEqual(['MU']));
  });

  it('no match, then clear search with focus back in the box', async () => {
    await open();
    typeInto(input(), 'zzz');
    await waitFor(() => expect(text()).toContain('No stocks match “zzz”'));
    expect(text()).toContain('0 of 5 stocks');
    expect(q('[data-slot="empty"]')?.className).toContain('border-line-outline');
    expect(q('[data-slot="empty"]')?.className).toContain('border-dashed');
    expect(text()).toContain('Try a symbol like AAPL or part of a company name.');
    click(button('Clear search'));
    await waitFor(() => expect(rowSymbols()).toHaveLength(5));
    expect(input().value).toBe('');
    expect(document.activeElement).toBe(input());
  });
});

describe('Sort', () => {
  const header = (name: string) =>
    all('th').find((th) => th.textContent?.trim() === name) as HTMLElement;

  it('defaults to symbol A to Z with aria-sort on Symbol', async () => {
    await open();
    expect(header('Symbol').getAttribute('aria-sort')).toBe('ascending');
    expect(header('Sector').getAttribute('aria-sort')).toBeNull();
  });

  it('sorts by sector both ways, symbol order inside a sector', async () => {
    await open();
    click(header('Sector').querySelector('button'));
    expect(rowSymbols()).toEqual(['XOM', 'JPM', 'AAPL', 'MSFT', 'MU']);
    expect(header('Sector').getAttribute('aria-sort')).toBe('ascending');
    expect(header('Symbol').getAttribute('aria-sort')).toBeNull();
    click(header('Sector').querySelector('button'));
    expect(rowSymbols()).toEqual(['AAPL', 'MSFT', 'MU', 'JPM', 'XOM']);
    expect(header('Sector').getAttribute('aria-sort')).toBe('descending');
  });

  it('price columns are buttons, and none has aria-sort', async () => {
    await open();
    for (const name of ['Price', 'Change', 'Change %']) {
      expect(header(name).querySelector('button')).not.toBeNull();
      expect(header(name).getAttribute('aria-sort')).toBeNull();
    }
  });

  it('on a phone the select sorts', async () => {
    setViewport(375, 812);
    await open();
    const select = q<HTMLSelectElement>('select') as HTMLSelectElement;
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
      select.value = 'symbol-desc';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(rowSymbols()).toEqual(['XOM', 'MU', 'MSFT', 'JPM', 'AAPL']);
  });
});

describe('Updates per second control', () => {
  const option = (value: string) =>
    [...(panel()?.querySelectorAll('button') ?? [])].find(
      (b) => b.textContent?.trim() === value,
    ) as HTMLButtonElement;
  const pressed = () =>
    [...document.querySelectorAll('[aria-labelledby="tick-rate-label"] button')].filter(
      (b) => b.getAttribute('aria-pressed') === 'true',
    );
  const configs = () => FakeSocket.last.sent.filter((m) => m.type === 'config');

  it('selects the server default, applies a pick, keeps it after a reconnect', async () => {
    await open();
    await openSettings(h.container);
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    expect(pressed().map((b) => b.textContent)).toEqual(['10']);
    const before = configs().length;
    click(option('60'));
    await Promise.resolve();
    expect(configs().slice(before)).toEqual([
      {
        type: 'config',
        tickRate: 60,
        paused: false,
        rowsPerTick: 20,
        breadth: 151,
        rankBy: 'price',
        rankCount: 0,
        summary: 151,
      },
    ]);
    expect(pressed().map((b) => b.textContent)).toEqual(['60']);

    vi.useFakeTimers();
    act(() => FakeSocket.last.serverClose());
    act(() => {
      vi.advanceTimersByTime(600);
    });
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    vi.useRealTimers();
    expect(FakeSocket.last.sent).toContainEqual(
      expect.objectContaining({ type: 'config', tickRate: 60 }),
    );
    expect(pressed().map((b) => b.textContent)).toEqual(['60']);
  });

  it('ignores a click on the selected option (deselect)', async () => {
    await open();
    await openSettings(h.container);
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    const before = configs().length;
    click(option('10'));
    await Promise.resolve();
    expect(pressed().map((b) => b.textContent)).toEqual(['10']);
    expect(configs()).toHaveLength(before);
  });

  it('moves focus with the arrow keys', async () => {
    await open();
    await openSettings(h.container);
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    act(() => option('10').focus());
    act(() => {
      option('10').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
      );
    });
    await waitFor(() => expect(document.activeElement).toBe(option('30')));
  });
});

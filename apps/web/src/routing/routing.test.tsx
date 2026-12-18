// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App.tsx';
import { FakeSocket } from '@/market/fakeSocket.ts';
import { fake } from '@/testing/fakeCharts.ts';
import {
  createHarness,
  type Harness,
  jsonResponse,
  typeInto,
  waitFor,
} from '@/testing/harness.tsx';
import { stubBoxSize } from '@/testing/layout.ts';
import { summaryResponse } from '@/testing/summaryMock.ts';
import { getCurrentKey, resetRouting } from './entries.ts';

vi.mock('lightweight-charts', async () => (await import('@/testing/fakeCharts.ts')).fakeLib);

const stocks = [
  { symbol: 'AAPL', name: 'Apple Inc.', sector: 'Technology' },
  { symbol: 'MSFT', name: 'Microsoft Corporation', sector: 'Technology' },
  { symbol: 'JPM', name: 'JPMorgan Chase & Co.', sector: 'Financials' },
];

let h: Harness;

const q = <T extends Element>(selector: string) => h.container.querySelector<T>(selector);
const all = (selector: string) => [...h.container.querySelectorAll(selector)];
const link = (name: string) =>
  all('a').find((a) => a.textContent?.trim() === name) as HTMLAnchorElement | undefined;
const rowLink = (symbol: string) =>
  q<HTMLAnchorElement>(`a[href="/stocks/${symbol}"]`) ?? undefined;
const click = (el: Element | undefined | null, init: MouseEventInit = {}) =>
  act(() => {
    el?.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }),
    );
  });

/** A click the browser would act on itself: did the app leave it alone? */
function leftToBrowser(el: Element | undefined | null, init: MouseEventInit): boolean {
  let prevented = true;
  const record = (event: Event) => {
    prevented = event.defaultPrevented;
    event.preventDefault(); // the test page must not really go anywhere
  };
  window.addEventListener('click', record);
  click(el, init);
  window.removeEventListener('click', record);
  return !prevented;
}

async function open(path: string) {
  window.history.replaceState(null, '', path);
  await h.render(<App />);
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
  fake.reset();
  resetRouting();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      const url = String(input);
      const summary = summaryResponse(url, stocks);
      if (summary) return summary;
      if (url.includes('/history')) {
        const ts = 1_797_600_000_000;
        return jsonResponse({
          symbol: 'AAPL',
          range: '1D',
          intervalMs: 300_000,
          points: [{ ts, price: 100 }],
        });
      }
      return jsonResponse({ stocks });
    }),
  );
  h = createHarness();
});

afterEach(() => {
  h.cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetRouting();
});

describe('One address per screen', () => {
  it('shows Markets at /', async () => {
    await open('/');
    await waitFor(() => expect(q('h1')?.textContent).toBe('Markets'));
    await waitFor(() => expect(rowLink('AAPL')).toBeDefined());
  });

  it('shows the stock page at /stocks/{symbol}, deep linked', async () => {
    await open('/stocks/AAPL');
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
  });

  it('shows "Page not found" elsewhere, with a link to Markets', async () => {
    await open('/nope/at/all');
    expect(q('h1')?.textContent).toBe('Page not found');
    const go = link('Go to Markets');
    expect(go?.getAttribute('href')).toBe('/');
    click(go);
    await waitFor(() => expect(q('h1')?.textContent).toBe('Markets'));
    expect(window.location.pathname).toBe('/');
  });
});

describe('Titles', () => {
  it('names each screen', async () => {
    await open('/');
    expect(document.title).toBe('Markets – Mini Trading App');
    act(() => window.history.pushState(null, '', '/stocks/AAPL'));
    await waitFor(() => expect(document.title).toBe('AAPL, Apple Inc. – Mini Trading App'));
    act(() => window.history.pushState(null, '', '/stocks/AAPL/nope'));
    await waitFor(() => expect(document.title).toBe('Page not found – Mini Trading App'));
  });
});

describe('Symbols in the address are upper-case', () => {
  it('replaces the entry and keeps the query', async () => {
    await open('/stocks/aapl?range=1W');
    const length = window.history.length;
    await waitFor(() => expect(window.location.pathname).toBe('/stocks/AAPL'));
    expect(window.location.search).toBe('?range=1W');
    expect(window.history.length).toBe(length);
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
  });
});

describe('Rows open the stock page', () => {
  it('each row is a link to its address, named by symbol and company', async () => {
    await open('/');
    await waitFor(() => expect(rowLink('AAPL')).toBeDefined());
    expect(rowLink('AAPL')?.getAttribute('href')).toBe('/stocks/AAPL');
    expect(rowLink('MSFT')?.getAttribute('href')).toBe('/stocks/MSFT');
    const visible = rowLink('AAPL')?.cloneNode(true) as HTMLElement;
    for (const hidden of visible.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
    expect(visible.textContent).toContain('AAPL');
    expect(visible.textContent).toContain('Apple Inc.');
  });

  it('opens in the app without a reload and keeps the one connection', async () => {
    await open('/');
    await waitFor(() => expect(rowLink('AAPL')).toBeDefined());
    const sockets = FakeSocket.instances.length;
    click(rowLink('AAPL'));
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
    expect(window.location.pathname).toBe('/stocks/AAPL');
    expect(FakeSocket.instances.length).toBe(sockets);
  });

  it('leaves a click with a modifier key to the browser', async () => {
    await open('/');
    await waitFor(() => expect(rowLink('AAPL')).toBeDefined());
    expect(leftToBrowser(rowLink('AAPL'), { ctrlKey: true })).toBe(true);
    expect(leftToBrowser(rowLink('AAPL'), { metaKey: true })).toBe(true);
    expect(leftToBrowser(rowLink('AAPL'), { shiftKey: true })).toBe(true);
    expect(leftToBrowser(rowLink('AAPL'), { button: 1 })).toBe(true);
    expect(window.location.pathname).toBe('/');
  });

  it('opens from a card on a phone', async () => {
    setViewport(375, 812);
    await open('/');
    await waitFor(() => expect(rowLink('AAPL')).toBeDefined());
    expect(rowLink('AAPL')?.closest('li')).not.toBeNull();
    click(rowLink('AAPL'));
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
  });
});

describe('Focus, scroll and title follow the screen', () => {
  it('moves focus to the heading and the scroll to the top after opening from a link', async () => {
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    window.scrollTo = scrollTo;
    await open('/');
    await waitFor(() => expect(rowLink('AAPL')).toBeDefined());
    click(rowLink('AAPL'));
    await waitFor(() => expect(document.activeElement).toBe(q('h1')));
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    expect(document.title.startsWith('AAPL, Apple Inc.')).toBe(true);
  });

  it('does not move focus on the first load', async () => {
    await open('/stocks/AAPL');
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
    expect(document.activeElement).toBe(document.body);
  });
});

describe('Back and Forward, and the list keeps its place', () => {
  const box = () => q<HTMLElement>('section[aria-label="Stock list"]') as HTMLElement;

  it('restores the search, the sort and the table box scroll position when the list comes back', async () => {
    await open('/');
    await waitFor(() => expect(rowLink('AAPL')).toBeDefined());
    const listState = window.history.state;
    typeInto(q<HTMLInputElement>('input') as HTMLInputElement, 'inc');
    click(all('th button').find((b) => b.textContent === 'Sector'));
    click(all('th button').find((b) => b.textContent === 'Sector'));
    box().scrollTop = 1000;
    await waitFor(() => expect(rowLink('AAPL')).toBeDefined());
    click(rowLink('AAPL'));
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));

    // Back: the browser returns to the entry of the list.
    window.history.replaceState(listState, '', '/');
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => expect(q('h1')?.textContent).toBe('Markets'));
    expect(q<HTMLInputElement>('input')?.value).toBe('inc');
    const sector = all('th').find((th) => th.textContent === 'Sector');
    expect(sector?.getAttribute('aria-sort')).toBe('descending');
    await waitFor(() => expect(box().scrollTop).toBe(1000));
    await waitFor(() => expect(document.activeElement).toBe(q('h1')));
  });

  it('keeps the sector filter when the list comes back', async () => {
    await open('/');
    await waitFor(() => expect(rowLink('AAPL')).toBeDefined());
    const listState = window.history.state;
    click(q('button[aria-label="Show only Financials"]'));
    await waitFor(() => expect(rowLink('AAPL')).toBeUndefined());
    click(rowLink('JPM'));
    await waitFor(() => expect(q('h1')?.textContent).toBe('JPMorgan Chase & Co.'));
    window.history.replaceState(listState, '', '/');
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => expect(q('h1')?.textContent).toBe('Markets'));
    expect(q<HTMLSelectElement>('#sector-filter')?.value).toBe('Financials');
    expect(rowLink('AAPL')).toBeUndefined();
  });

  it('on a phone restores the page scroll position', async () => {
    setViewport(375, 812);
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo;
    await open('/');
    await waitFor(() => expect(rowLink('AAPL')).toBeDefined());
    const listState = window.history.state;
    Object.defineProperty(window, 'scrollY', { value: 1000, configurable: true });
    click(rowLink('AAPL'));
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
    scrollTo.mockClear();
    window.history.replaceState(listState, '', '/');
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => expect(q('h1')?.textContent).toBe('Markets'));
    expect(scrollTo).toHaveBeenCalledWith(0, 1000);
  });

  it('keeps a price sort when the list comes back, and asks for the rank again', async () => {
    await open('/');
    await waitFor(() => expect(rowLink('AAPL')).toBeDefined());
    act(() => FakeSocket.last.hello());
    const listState = window.history.state;
    const price = () => all('th').find((th) => th.textContent === 'Price');
    click(price()?.querySelector('button'));
    click(price()?.querySelector('button'));
    expect(price()?.getAttribute('aria-sort')).toBe('ascending');
    click(rowLink('AAPL'));
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
    await Promise.resolve();
    expect(FakeSocket.last.sent.filter((m) => m.type === 'config').at(-1)).toMatchObject({
      rankCount: 0,
    });

    window.history.replaceState(listState, '', '/');
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => expect(q('h1')?.textContent).toBe('Markets'));
    expect(price()?.getAttribute('aria-sort')).toBe('ascending');
    await waitFor(() =>
      expect(FakeSocket.last.sent.filter((m) => m.type === 'config').at(-1)).toMatchObject({
        rankBy: 'price',
        rankCount: 151,
      }),
    );
  });

  it('a new visit to the list starts with defaults', async () => {
    await open('/');
    await waitFor(() => expect(rowLink('AAPL')).toBeDefined());
    typeInto(q<HTMLInputElement>('input') as HTMLInputElement, 'inc');
    click(rowLink('AAPL'));
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
    // A new entry for "/" (a link, not Back)
    click(link('Markets'));
    await waitFor(() => expect(q('h1')?.textContent).toBe('Markets'));
  });
});

describe('The back link', () => {
  it('goes back in history when the page was opened from the list', async () => {
    await open('/');
    await waitFor(() => expect(rowLink('AAPL')).toBeDefined());
    click(rowLink('AAPL'));
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    const length = window.history.length;
    click(link('Markets'));
    expect(back).toHaveBeenCalledTimes(1);
    expect(window.history.length).toBe(length);
  });

  it('moves to the list at the top when the page was opened directly', async () => {
    await open('/stocks/AAPL');
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    const key = getCurrentKey();
    click(link('Markets'));
    await waitFor(() => expect(q('h1')?.textContent).toBe('Markets'));
    expect(back).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe('/');
    expect(getCurrentKey()).not.toBe(key);
    expect(q<HTMLInputElement>('input')?.value).toBe('');
  });

  it('leaves a modified click to the browser', async () => {
    await open('/stocks/AAPL');
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    expect(leftToBrowser(link('Markets'), { ctrlKey: true })).toBe(true);
    expect(back).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe('/stocks/AAPL');
  });
});

describe('History entries', () => {
  it('gives every entry a key and replaces without changing it', async () => {
    await open('/');
    const first = getCurrentKey();
    expect(first).not.toBe('');
    expect(window.history.state.key).toBe(first);
    await waitFor(() => expect(rowLink('AAPL')).toBeDefined());
    click(rowLink('AAPL'));
    await waitFor(() => expect(q('h1')?.textContent).toBe('Apple Inc.'));
    const second = getCurrentKey();
    expect(second).not.toBe(first);
    expect(window.history.state).toMatchObject({ key: second, from: '/' });
  });
});

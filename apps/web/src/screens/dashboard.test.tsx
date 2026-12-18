// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setRenderProbe } from '@/lib/renderProbe.ts';
import { FakeSocket } from '@/market/fakeSocket.ts';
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

const stocks = [
  { symbol: 'MSFT', name: 'Microsoft Corporation', sector: 'Technology', marketCap: 3.2e12 },
  { symbol: 'AAPL', name: 'Apple Inc.', sector: 'Technology', marketCap: 3.48e12 },
  { symbol: 'JPM', name: 'JPMorgan Chase & Co.', sector: 'Financials', marketCap: 675e9 },
  { symbol: 'XOM', name: 'Exxon Mobil Corporation', sector: 'Energy', marketCap: 480e9 },
  { symbol: 'UNH', name: 'UnitedHealth Group', sector: 'Health Care', marketCap: 500e9 },
];

const text = () => h.container.textContent ?? '';
const q = <T extends Element>(selector: string) => document.querySelector<T>(selector);
const all = (selector: string) => [...document.querySelectorAll(selector)];
const click = (el: Element | undefined | null) => act(() => (el as HTMLElement).click());
const button = (name: string) =>
  all('button').find((b) => b.textContent?.trim() === name) as HTMLButtonElement | undefined;
const rowSymbols = () =>
  all('tbody tr[aria-rowindex] td:first-child .truncate:first-child').map((e) => e.textContent);
const configs = () => FakeSocket.last.sent.filter((m) => m.type === 'config');
/** The tile's name: its text without the parts hidden from assistive technology. */
const tileName = (b: Element) => {
  const copy = b.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return copy.textContent;
};
const tile = (sector: string) =>
  all('[aria-label="Sectors today"] button').find((b) =>
    tileName(b)?.startsWith(`${sector},`),
  ) as HTMLButtonElement;
const sectorSelect = () => q<HTMLSelectElement>('#sector-filter') as HTMLSelectElement;
const setViewport = (width: number, height = 800) =>
  (window as unknown as { happyDOM: { setViewport: (v: object) => void } }).happyDOM.setViewport({
    width,
    height,
  });

function summaryMessage(extra: Record<string, unknown> = {}) {
  return {
    type: 'summary',
    count: 151,
    sectors: [
      { sector: 'Technology', count: 2, advancing: 2, declining: 0, changePercent: 0.62 },
      { sector: 'Health Care', count: 1, advancing: 1, declining: 0, changePercent: 0.12 },
      { sector: 'Financials', count: 1, advancing: 0, declining: 1, changePercent: -0.18 },
      { sector: 'Energy', count: 1, advancing: 0, declining: 1, changePercent: -0.61 },
    ],
    gainers: [{ symbol: 'AAPL', changePercent: 0.75 }],
    losers: [{ symbol: 'XOM', changePercent: -0.61 }],
    mostActive: [
      { symbol: 'AAPL', volume: 12_400_000, averageVolume: 52_000_000 },
      { symbol: 'MSFT', volume: 5_810_000, averageVolume: 21_000_000 },
      { symbol: 'XOM', volume: 4_120_000, averageVolume: 15_600_000 },
      { symbol: 'JPM', volume: 2_390_000, averageVolume: 9_100_000 },
    ],
    ts: 1,
    ...extra,
  };
}

async function open(path = '/') {
  fetchMock.mockImplementation(async () => jsonResponse({ stocks }));
  window.history.replaceState(null, '', path);
  await h.render(<Markets />);
  await waitFor(() => expect(q('tbody tr[aria-rowindex], ul li')).not.toBeNull());
  act(() => FakeSocket.last.hello({ tickRate: 10 }));
}

const flushQuotes = () => {
  h.frame();
};

beforeEach(() => {
  setViewport(1280);
  stubBoxSize();
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  h = createHarness({ rowsPerTick: 20 });
});

afterEach(() => {
  vi.restoreAllMocks();
  setRenderProbe(null);
  h.cleanup();
  vi.unstubAllGlobals();
});

describe('Only the table scrolls on desktop', () => {
  it('the table is in a focusable, named region that scrolls on its own', async () => {
    await open();
    const box = q<HTMLElement>('section[aria-label="Stock list"]');
    expect(box?.tabIndex).toBe(0);
    expect(box?.className).toContain('overflow-auto');
    expect(box?.contains(q('table'))).toBe(true);
    expect(q('thead th')?.className).toContain('sticky');
  });

  it('on a phone the page scrolls: no table box', async () => {
    setViewport(375, 812);
    await open();
    expect(q('section[aria-label="Stock list"]')).toBeNull();
    expect(q('ul[aria-label="Stocks"]')).not.toBeNull();
  });

  it('only the rows on screen exist, with the total in aria-rowcount', async () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({
      symbol: `S${String(i).padStart(4, '0')}`,
      name: `Company ${i}`,
      sector: 'Technology',
    }));
    fetchMock.mockImplementation(async () => jsonResponse({ stocks: many }));
    window.history.replaceState(null, '', '/?stocks=5000');
    await h.render(<Markets />);
    await waitFor(() => expect(q('tbody tr[aria-rowindex]')).not.toBeNull());
    expect(all('tbody tr[aria-rowindex]').length).toBeLessThan(100);
    expect(q('table')?.getAttribute('aria-rowcount')).toBe('5001');
  });
});

describe('Summary strip', () => {
  const strip = () => q('section[aria-label="Market summary"]');

  it('shows dashes before the first message, then the movers and the 3 most active', async () => {
    await open();
    expect(strip()?.textContent).toContain('Top moversGainer—Loser—');
    expect(strip()?.textContent).toContain('Most active—');
    act(() => FakeSocket.last.receive(summaryMessage()));
    const content = strip()?.textContent ?? '';
    expect(content).toContain('AAPLApple Inc.+0.75%');
    expect(content).toContain('XOMExxon Mobil Corporation−0.61%');
    expect(content).toContain('12.4M');
    expect(content).toContain('4.12M');
    expect(content).not.toContain('2.39M'); // only the first 3
  });

  it('says so when nobody is up', async () => {
    await open();
    act(() => FakeSocket.last.receive(summaryMessage({ gainers: [] })));
    expect(strip()?.textContent).toContain('None up');
  });

  it('keeps its last values while the connection is lost', async () => {
    await open();
    act(() => FakeSocket.last.receive(summaryMessage()));
    act(() => FakeSocket.last.serverClose());
    expect(strip()?.textContent).toContain('AAPL');
  });

  it('asks for the list size and not for a summary of another size', async () => {
    await open();
    expect(configs().at(-1)).toMatchObject({ summary: 151 });
    act(() => FakeSocket.last.receive(summaryMessage({ count: 5 })));
    expect(strip()?.textContent).toContain('Top moversGainer—'); // count 5 is not 151
  });

  it('three summary messages re-render neither the list nor its rows', async () => {
    await open();
    const renders: string[] = [];
    setRenderProbe((component, key) => renders.push(`${component}:${key}`));
    for (let i = 0; i < 3; i++) {
      act(() => FakeSocket.last.receive(summaryMessage({ ts: i + 1 })));
    }
    h.frame();
    expect(renders).toEqual([]);
  });
});

describe('Sectors today and the Sector filter', () => {
  async function withSummary() {
    await open();
    act(() => FakeSocket.last.receive(summaryMessage()));
  }

  it('shows one row per sector A to Z, with a name that says the direction', async () => {
    await withSummary();
    const names = all('[aria-label="Sectors today"] button').map(tileName);
    expect(names).toEqual([
      'Energy, down 0.61% on average, 0 up, 1 down',
      'Financials, down 0.18% on average, 0 up, 1 down',
      'Health Care, up 0.12% on average, 1 up, 0 down',
      'Technology, up 0.62% on average, 2 up, 0 down',
    ]);
    expect(tile('Energy').textContent).toContain('−0.61%');
    expect(tile('Energy').textContent).toContain('▼1');
    expect(tile('Technology').dataset.direction).toBe('up');
    expect(tile('Energy').dataset.direction).toBe('down');
  });

  it('keeps the A to Z order when a later summary ranks the sectors the other way', async () => {
    await withSummary();
    const before = all('[aria-label="Sectors today"] button').map(
      (b) => tileName(b)?.split(',')[0],
    );
    act(() =>
      FakeSocket.last.receive(
        summaryMessage({
          sectors: [
            { sector: 'Energy', count: 1, advancing: 1, declining: 0, changePercent: 0.9 },
            { sector: 'Health Care', count: 1, advancing: 1, declining: 0, changePercent: 0.2 },
            { sector: 'Financials', count: 1, advancing: 0, declining: 1, changePercent: -0.1 },
            { sector: 'Technology', count: 2, advancing: 0, declining: 2, changePercent: -0.4 },
          ],
          ts: 2,
        }),
      ),
    );
    const after = all('[aria-label="Sectors today"] button').map((b) => tileName(b)?.split(',')[0]);
    expect(after).toEqual(before);
    expect(tile('Energy').dataset.direction).toBe('up');
    expect(tile('Technology').dataset.direction).toBe('down');
  });

  it('draws each bar from the centre: right for a rise, left for a fall, longest for the biggest move', async () => {
    await withSummary();
    const bar = (sector: string) =>
      tile(sector).querySelector<HTMLElement>('[data-slot="sector-bar"] > span:nth-child(2)');
    expect(bar('Technology')?.style.left).toBe('50%');
    expect(bar('Energy')?.style.right).toBe('50%');
    const width = (sector: string) => Number.parseFloat(bar(sector)?.style.width ?? '0');
    expect(width('Technology')).toBe(50);
    expect(width('Energy')).toBeLessThan(width('Technology'));
    expect(width('Energy')).toBeGreaterThan(width('Financials'));
  });

  it('before a summary the sectors of the list show A to Z with no figures', async () => {
    await open();
    const names = all('[aria-label="Sectors today"] button').map(tileName);
    expect(names).toEqual([
      'Energy, no figures yet',
      'Financials, no figures yet',
      'Health Care, no figures yet',
      'Technology, no figures yet',
    ]);
  });

  it('a tile filters the table, shows in the dropdown, and a second press clears it', async () => {
    await withSummary();
    click(tile('Energy'));
    expect(rowSymbols()).toEqual(['XOM']);
    expect(tile('Energy').getAttribute('aria-pressed')).toBe('true');
    expect(sectorSelect().value).toBe('Energy');
    expect(text()).toContain('1 of 5 stocks');
    click(tile('Energy'));
    expect(rowSymbols()).toHaveLength(5);
    expect(tile('Energy').getAttribute('aria-pressed')).toBe('false');
  });

  it('the dropdown lists All sectors and the sectors A to Z', async () => {
    await open();
    expect([...sectorSelect().options].map((o) => o.textContent)).toEqual([
      'All sectors',
      'Energy',
      'Financials',
      'Health Care',
      'Technology',
    ]);
  });

  it('choosing a sector shows a chip and the count; the chip clears it', async () => {
    await open();
    act(() => {
      sectorSelect().value = 'Health Care';
      sectorSelect().dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(rowSymbols()).toEqual(['UNH']);
    expect(text()).toContain('1 of 5 stocks');
    click(button('Health Care') ?? q('button[aria-label="Remove sector filter Health Care"]'));
    expect(rowSymbols()).toHaveLength(5);
    expect(sectorSelect().value).toBe('');
    expect(q('button[aria-label="Remove sector filter Health Care"]')).toBeNull();
  });

  it('a row sector button sets the filter and does not open the stock', async () => {
    await open();
    const before = window.location.pathname;
    click(q('button[aria-label="Show only Energy"]'));
    expect(rowSymbols()).toEqual(['XOM']);
    expect(sectorSelect().value).toBe('Energy');
    expect(window.location.pathname).toBe(before);
  });

  it('works with search and a static sort', async () => {
    await open();
    click(all('th button').find((b) => b.textContent === 'Market cap'));
    click(q('button[aria-label="Show only Technology"]'));
    expect(rowSymbols()).toEqual(['AAPL', 'MSFT']);
    typeInto(q<HTMLInputElement>('#stock-search') as HTMLInputElement, 'micro');
    await waitFor(() => expect(rowSymbols()).toEqual(['MSFT']));
  });
});

describe('Hide summary', () => {
  const toggle = () =>
    all('button').find((b) => /(Hide|Show) summary/.test(b.textContent ?? '')) as HTMLButtonElement;

  it('folds the summary and the tiles, reads Show summary, and is kept', async () => {
    await open();
    expect(toggle().textContent).toBe('Hide summary');
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(q('section[aria-label="Market summary"]')).not.toBeNull();
    click(toggle());
    expect(q('section[aria-label="Market summary"]')).toBeNull();
    expect(q('[aria-label="Sectors today"]')).toBeNull();
    expect(toggle().textContent).toBe('Show summary');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    const region = document.getElementById(toggle().getAttribute('aria-controls') ?? '');
    expect(region?.hidden).toBe(true);

    h.cleanup();
    h = createHarness({ rowsPerTick: 20 });
    await open();
    expect(toggle().textContent).toBe('Show summary');
    expect(q('section[aria-label="Market summary"]')).toBeNull();
  });
});

describe('Day range, 1D, volume and market cap', () => {
  const spark = Array.from({ length: 32 }, (_, i) => 200 + i * 0.5);
  const snapshot = () =>
    act(() =>
      FakeSocket.last.receive({
        type: 'snapshot',
        quotes: [
          {
            symbol: 'AAPL',
            price: 215.5,
            change: 1.5,
            changePercent: 0.7,
            ts: 1,
            low: 200,
            high: 220,
            volume: 12_400_000,
            spark,
          },
        ],
      }),
    );
  const aapl = () => q('a[href="/stocks/AAPL"]')?.closest('tr') as HTMLTableRowElement;

  it('shows the headers and a market cap before any quote, dashes for the live fields', async () => {
    await open();
    expect(all('thead th').map((th) => th.textContent?.trim())).toEqual([
      'Symbol',
      'Sector',
      'Price',
      'Change',
      'Change %',
      'Day range',
      '1D',
      'Volume',
      'Market cap',
      'Watchlist',
    ]);
    const cells = [...aapl().querySelectorAll('td')].map((td) => td.textContent);
    expect(cells.slice(5)).toEqual(['—', '—', '—', '$3.48T', '']);
  });

  it('a row shows its range, line, volume and market cap once its snapshot arrived', async () => {
    await open();
    snapshot();
    flushQuotes();
    const cells = [...aapl().querySelectorAll('td')];
    expect(cells[5]?.textContent).toBe('Day range 200.00 to 220.00200.00220.00');
    expect(cells[5]?.querySelector('[data-slot="range-marker"]')?.getAttribute('style')).toContain(
      'left: 77.5%',
    );
    expect(cells[6]?.querySelector('path')?.getAttribute('d')).toMatch(/^M0\.0 /);
    expect(cells[7]?.textContent).toBe('12.4M');
    expect(cells[8]?.textContent).toBe('$3.48T');
  });

  it('the 1D line follows the live price and is rebuilt only for that row', async () => {
    await open();
    snapshot();
    flushQuotes();
    const path = () => aapl().querySelector('svg[width="84"] path')?.getAttribute('d');
    const before = path();
    act(() =>
      FakeSocket.last.receive({
        type: 'quotes',
        seq: 1,
        quotes: [{ symbol: 'AAPL', price: 190, change: -3, changePercent: -1.5, ts: 2 }],
      }),
    );
    flushQuotes();
    expect(path()).not.toBe(before);
    expect(path()).toMatch(/L84\.0 26\.0$/); // the last point is the new low
    expect(aapl().querySelector('svg[width="84"]')?.getAttribute('class')).toContain('text-loss');
  });

  it('sorts by market cap, largest first, with aria-sort', async () => {
    await open();
    click(all('th button').find((b) => b.textContent === 'Market cap'));
    expect(rowSymbols()).toEqual(['AAPL', 'MSFT', 'JPM', 'UNH', 'XOM']);
    expect(
      all('th')
        .find((th) => th.textContent === 'Market cap')
        ?.getAttribute('aria-sort'),
    ).toBe('descending');
    click(all('th button').find((b) => b.textContent === 'Market cap'));
    expect(rowSymbols()).toEqual(['XOM', 'UNH', 'JPM', 'MSFT', 'AAPL']);
  });

  it('sorts by volume with the latest rank, reversed, and asks the server', async () => {
    await open();
    click(all('th button').find((b) => b.textContent === 'Volume'));
    await Promise.resolve();
    expect(configs().at(-1)).toMatchObject({ rankBy: 'volume', rankCount: 151 });
    const filler = Array.from({ length: 146 }, (_, i) => `Z${String(i).padStart(3, '0')}`);
    act(() =>
      FakeSocket.last.receive({
        type: 'rank',
        by: 'volume',
        count: 151,
        symbols: [...filler, 'UNH', 'JPM', 'XOM', 'MSFT', 'AAPL'],
        ts: 1,
      }),
    );
    await waitFor(() => expect(rowSymbols()).toEqual(['AAPL', 'MSFT', 'XOM', 'JPM', 'UNH']));
  });
});

describe('Stream settings panel', () => {
  const trigger = () =>
    all('button').find((b) => b.textContent?.includes('Stream settings')) as HTMLButtonElement;

  it('the button shows the current values', async () => {
    await open();
    expect(trigger().textContent).toContain('151 stocks · 10/s · 20%');
    // Named by its visible text, so speech input can say what the screen shows.
    expect(trigger().hasAttribute('aria-label')).toBe(false);
  });

  it('the stocks, rows and rate controls are not in the page until it opens', async () => {
    await open();
    expect(q('#stock-count')).toBeNull();
    expect(q('[aria-labelledby="rows-per-tick-label"]')).toBeNull();
    await openSettings(h.container);
    expect(panel()?.getAttribute('aria-labelledby')).toBeTruthy();
    expect(panel()?.textContent).toContain('Stream settings');
    expect(panel()?.textContent).toContain('For stress tests. Changes apply at once.');
    expect(q<HTMLSelectElement>('#stock-count')?.value).toBe('151');
    expect(
      all('[aria-labelledby="rows-per-tick-label"] [aria-pressed="true"]').map(
        (b) => b.textContent,
      ),
    ).toEqual(['20%']);
  });

  it('opens with focus inside, applies a pick at once, and shows it on the button', async () => {
    await open();
    await openSettings(h.container);
    await waitFor(() => expect(panel()?.contains(document.activeElement)).toBe(true));
    const before = configs().length;
    click(all('[aria-labelledby="tick-rate-label"] button').find((b) => b.textContent === '60'));
    await Promise.resolve();
    expect(configs().slice(before)).toHaveLength(1);
    expect(configs().at(-1)).toMatchObject({ tickRate: 60 });
    expect(trigger().textContent).toContain('60/s');
  });

  it('Escape closes it and focus returns to the button', async () => {
    await open();
    await openSettings(h.container);
    act(() => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
    });
    await waitFor(() => expect(panel()).toBeNull());
    expect(document.activeElement).toBe(trigger());
  });

  it('prices keep moving behind it', async () => {
    await open();
    await openSettings(h.container);
    act(() =>
      FakeSocket.last.receive({
        type: 'quotes',
        seq: 1,
        quotes: [{ symbol: 'AAPL', price: 321.5, change: 1, changePercent: 1, ts: 5 }],
      }),
    );
    flushQuotes();
    expect(text()).toContain('$321.50');
  });

  it('the Pause button and the readout stay in the header', async () => {
    await open();
    expect(button('Pause')).toBeDefined();
    expect(q('dl')).not.toBeNull();
    expect(q('[role="status"]')?.textContent).toContain('Live');
  });

  it('on a phone the panel takes the full width', async () => {
    setViewport(375, 812);
    await open();
    await openSettings(h.container);
    expect(panel()?.className).toContain('data-[side=right]:w-full');
  });
});

describe('Phone controls', () => {
  it('shows search, sort, Sector, Stream settings, Pause and Hide summary', async () => {
    setViewport(375, 812);
    await open();
    expect(q('#stock-search')).not.toBeNull();
    expect(q('select[aria-label="Sort stocks"]')).not.toBeNull();
    expect(q('select[aria-label="Sector"]')).not.toBeNull();
    for (const name of ['Pause', 'Hide summary']) expect(button(name)).toBeDefined();
    expect(all('button').some((b) => b.textContent?.includes('Stream settings'))).toBe(true);
    for (const b of all('[aria-label="Sectors today"] button')) {
      expect(b.className).toMatch(/(^| )h-10( |$)/); // 40 px rows on a phone
    }
  });
});

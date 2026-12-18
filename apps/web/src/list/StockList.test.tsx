// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setRenderProbe } from '@/lib/renderProbe.ts';
import { FakeSocket, quote } from '@/market/fakeSocket.ts';
import { createHarness, type Harness, makeStocks } from '@/testing/harness.tsx';
import { stubBoxSize } from '@/testing/layout.ts';
import { DEFAULT_SORT } from './order.ts';
import { StockList } from './StockList.tsx';

let h: Harness;
const renders = new Map<string, number>();
const count = (key: string) => renders.get(key) ?? 0;

const q = (selector: string) => h.container.querySelector(selector);
const all = (selector: string) => [...h.container.querySelectorAll(selector)];

function setViewport(width: number, height = 800) {
  (window as unknown as { happyDOM: { setViewport: (v: object) => void } }).happyDOM.setViewport({
    width,
    height,
  });
}

async function show(total: number) {
  const rows = makeStocks(total);
  const symbols = rows.map((s) => s.symbol);
  await h.render(
    <StockList
      rows={rows}
      symbols={symbols}
      sort={DEFAULT_SORT}
      onSort={() => {}}
      onSector={() => {}}
    />,
  );
  return rows;
}

beforeEach(() => {
  // happy-dom's animations reject when cancelled; the flash has its own tests
  Element.prototype.animate = (() => ({ cancel: () => {} })) as unknown as Element['animate'];
  setViewport(1280, 800);
  stubBoxSize();
  renders.clear();
  setRenderProbe((component, key) => {
    const name = `${component}:${key}`;
    renders.set(name, count(name) + 1);
  });
  h = createHarness();
});

afterEach(() => {
  vi.restoreAllMocks();
  setRenderProbe(null);
  h.cleanup();
});

describe('Only the visible rows exist in the page', () => {
  it('renders fewer than 100 of 5,000 rows, with aria-rowcount and aria-rowindex', async () => {
    await show(5000);
    const rows = all('tbody tr[aria-rowindex]');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThan(100);
    expect(q('table')?.getAttribute('aria-rowcount')).toBe('5001');
    expect(rows[0]?.getAttribute('aria-rowindex')).toBe('2');
    expect(rows.at(-1)?.getAttribute('aria-rowindex')).toBe(String(rows.length + 1));
    expect(q('thead tr')?.getAttribute('aria-rowindex')).toBe('1');
  });

  it('desktop rows are 60 px high', async () => {
    await show(50);
    for (const row of all('tbody tr[aria-rowindex]')) {
      expect((row as HTMLElement).style.height).toBe('60px');
    }
  });

  it('the phone layout renders 68 px cards in a list', async () => {
    setViewport(375, 812);
    await show(5000);
    const cards = all('ul li');
    expect(q('table')).toBeNull();
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.length).toBeLessThan(100);
    expect((cards[0] as HTMLElement).style.height).toBe('68px');
    expect(cards[0]?.getAttribute('aria-setsize')).toBe('5000');
    expect(cards[0]?.getAttribute('aria-posinset')).toBe('1');
    expect(cards[0]?.textContent).toContain('AAPL');
    expect(cards[0]?.textContent).toContain('Apple Inc.');
  });
});

describe('A phone card keeps its layout when prices arrive', () => {
  // happy-dom has no layout: the name column's width follows the price block's, so the test
  // checks that the block has one fixed width, whatever it holds. Playwright measures the pixels.
  const block = () => q('ul li [data-slot="card-price"]') as HTMLElement;
  const fixed = () =>
    block()
      .className.split(' ')
      .filter((c) => /^w-/.test(c));

  it('gives the price block one fixed width before and after prices, short or long', async () => {
    setViewport(375, 812);
    await show(5);
    const before = fixed();
    expect(before).toEqual(['w-[11ch]']);
    expect(block().className).toContain('shrink-0');
    expect(block().className).toContain('tabular-nums');
    act(() => FakeSocket.last.hello());
    for (const price of [9.99, 1234.56]) {
      act(() =>
        FakeSocket.last.receive({
          type: 'snapshot',
          quotes: [{ symbol: 'AAPL', price, change: 1, changePercent: 0.5, ts: 1 }],
        }),
      );
      h.frame();
      expect(block().textContent).toContain(price === 9.99 ? '$9.99' : '$1,234.56');
      expect(fixed()).toEqual(before);
    }
    expect((q('ul li') as HTMLElement).style.height).toBe('68px');
  });
});

describe('Live price per visible row', () => {
  it('shows an em dash before the first quote, then the formatted quote', async () => {
    await show(5);
    const price = () => q('tbody tr[aria-rowindex] td:nth-child(3)')?.textContent;
    expect(price()).toBe('—');
    expect(q('tbody tr[aria-rowindex] td:nth-child(4)')?.textContent).toBe('—');
    act(() => FakeSocket.last.hello());
    act(() =>
      FakeSocket.last.receive({
        type: 'snapshot',
        quotes: [{ symbol: 'AAPL', price: 1234.5, change: 1.24, changePercent: 0.54, ts: 1 }],
      }),
    );
    h.frame();
    expect(price()).toBe('$1,234.50');
    expect(q('tbody tr[aria-rowindex] td:nth-child(4)')?.textContent).toBe('+1.24');
    expect(q('tbody tr[aria-rowindex] td:nth-child(5)')?.textContent).toBe('+0.54%');
  });

  it('shows the last known price of a row at once when it mounts', async () => {
    act(() => FakeSocket.last.hello());
    act(() => FakeSocket.last.receive({ type: 'snapshot', quotes: [quote('AAPL', 231.04, 1)] }));
    h.frame();
    await show(5);
    expect(q('tbody tr[aria-rowindex] td:nth-child(3)')?.textContent).toBe('$231.04');
  });

  it('a batch changing only AAPL re-renders only the AAPL cells', async () => {
    await show(20);
    act(() => FakeSocket.last.hello());
    act(() =>
      FakeSocket.last.receive({
        type: 'snapshot',
        quotes: makeStocks(20).map((s, i) => quote(s.symbol, 10 + i, 1)),
      }),
    );
    h.frame();
    const before = new Map(renders);
    act(() => FakeSocket.last.receive({ type: 'quotes', seq: 1, quotes: [quote('AAPL', 99, 2)] }));
    h.frame();
    const changed = [...renders].filter(([key, value]) => value !== (before.get(key) ?? 0));
    expect(changed.map(([key]) => key).sort()).toEqual([
      'ChangeValue:AAPL',
      'DayCells:AAPL',
      'PercentValue:AAPL',
      'PriceValue:AAPL',
    ]);
    expect(count('StockList:')).toBe(before.get('StockList:'));
    expect(count('StockRow:AAPL')).toBe(before.get('StockRow:AAPL'));
  });

  it('no element holding a price is a live region', async () => {
    await show(10);
    for (const price of all('tbody tr td:nth-child(3), tbody tr td:nth-child(3) *')) {
      expect(
        price.closest('[aria-live], [role="status"], [role="alert"], [role="log"]'),
      ).toBeNull();
    }
  });
});

describe('Up and down shown three ways', () => {
  async function withChange(change: number, changePercent: number) {
    await show(3);
    act(() => FakeSocket.last.hello());
    act(() =>
      FakeSocket.last.receive({
        type: 'snapshot',
        quotes: [{ symbol: 'AAPL', price: 10, change, changePercent, ts: 1 }],
      }),
    );
    h.frame();
    return all('tbody tr[aria-rowindex]:first-of-type td [data-direction]');
  }

  it('up: sign, icon and gain color', async () => {
    const cells = await withChange(1.24, 0.54);
    expect(cells.map((c) => c.textContent)).toEqual(['+1.24', '+0.54%']);
    for (const cell of cells) {
      expect(cell.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
      expect(cell.className).toContain('text-gain');
    }
  });

  it('down: minus sign, icon and loss color', async () => {
    const cells = await withChange(-2.13, -0.51);
    expect(cells.map((c) => c.textContent)).toEqual(['−2.13', '−0.51%']);
    for (const cell of cells) {
      expect(cell.querySelector('svg')).not.toBeNull();
      expect(cell.className).toContain('text-loss');
    }
  });

  it('the up icon points up and the down icon points down, the same in both cells', async () => {
    const shape = (cells: Element[]) =>
      cells.map((c) => c.querySelector('svg path')?.getAttribute('d'));
    const up = shape(await withChange(1.24, 0.54));
    h.cleanup();
    h = createHarness();
    const down = shape(await withChange(-2.13, -0.51));
    expect(up[0]).toBeTruthy();
    expect(up[0]).toBe(up[1]);
    expect(down[0]).toBeTruthy();
    expect(down[0]).toBe(down[1]);
    expect(up[0]).not.toBe(down[0]);
  });

  it('unchanged: no sign, no icon, muted', async () => {
    const cells = await withChange(0, 0);
    expect(cells.map((c) => c.textContent)).toEqual(['0.00', '0.00%']);
    for (const cell of cells) {
      expect(cell.querySelector('svg')).toBeNull();
      expect(cell.className).toContain('text-muted-foreground');
    }
  });

  it('each cell takes its direction from its own value as shown', async () => {
    const cells = await withChange(-0.01, -0.004);
    expect(cells.map((c) => c.textContent)).toEqual(['−0.01', '0.00%']);
    expect(cells[0]?.className).toContain('text-loss');
    expect(cells[1]?.className).toContain('text-muted-foreground');
    expect(cells[1]?.querySelector('svg')).toBeNull();
  });
});

// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSocket } from '@/market/fakeSocket.ts';
import { createHarness, type Harness, makeStocks } from '@/testing/harness.tsx';
import { stubBoxSize } from '@/testing/layout.ts';
import { DEFAULT_SORT } from './order.ts';
import { StockList } from './StockList.tsx';

let h: Harness;

beforeEach(() => {
  vi.useFakeTimers();
  (window as unknown as { happyDOM: { setViewport: (v: object) => void } }).happyDOM.setViewport({
    width: 1280,
    height: 800,
  });
  // The table box is 644 px high: under its 44 px header, 10 rows of 60 px are on screen.
  stubBoxSize(644);
  h = createHarness();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  h.cleanup();
});

describe('First subscription window', () => {
  it('10 rows on screen subscribe rows 0 to 19: the rows on screen and as many above and below', async () => {
    const rows = makeStocks(151);
    const symbols = rows.map((s) => s.symbol);
    act(() => FakeSocket.last.hello());
    await h.render(
      <StockList
        rows={rows}
        symbols={symbols}
        sort={DEFAULT_SORT}
        onSort={() => {}}
        onSector={() => {}}
      />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    const subscribes = FakeSocket.last.sent.filter((m) => m.type === 'subscribe');
    expect(subscribes).toEqual([{ type: 'subscribe', symbols: symbols.slice(0, 20) }]);
    expect(FakeSocket.last.sent.filter((m) => m.type === 'unsubscribe')).toEqual([]);
  });
});

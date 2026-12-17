// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSocket } from '@/market/fakeSocket.ts';
import { createHarness, type Harness, makeStocks } from '@/testing/harness.tsx';
import { DEFAULT_SORT } from './order.ts';
import { StockList } from './StockList.tsx';

let h: Harness;

beforeEach(() => {
  vi.useFakeTimers();
  (window as unknown as { happyDOM: { setViewport: (v: object) => void } }).happyDOM.setViewport({
    width: 1280,
    height: 800,
  });
  // The list body starts 200 px down the page: content above it. Only known once measured.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const top = this.tagName === 'TBODY' ? 200 : 0;
    return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top } as DOMRect;
  });
  h = createHarness();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  h.cleanup();
});

describe('First subscription window', () => {
  it('waits for the measured scroll margin: 10 rows on screen subscribe rows 0 to 19', async () => {
    const rows = makeStocks(151);
    const symbols = rows.map((s) => s.symbol);
    act(() => FakeSocket.last.hello());
    await h.render(
      <StockList rows={rows} symbols={symbols} sort={DEFAULT_SORT} onSort={() => {}} />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    const subscribes = FakeSocket.last.sent.filter((m) => m.type === 'subscribe');
    expect(subscribes).toEqual([{ type: 'subscribe', symbols: symbols.slice(0, 20) }]);
    expect(FakeSocket.last.sent.filter((m) => m.type === 'unsubscribe')).toEqual([]);
  });
});

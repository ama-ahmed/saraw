// @vitest-environment happy-dom
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FakeSocket, quote } from './fakeSocket.ts';
import { type Market, MarketProvider, useConnectionState, useQuote } from './market.tsx';
import { MarketSocket } from './marketSocket.ts';
import { QuoteStore } from './quoteStore.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const renders = new Map<string, number>();
const count = (key: string) => renders.get(key) ?? 0;

function Price({ symbol }: { symbol: string }) {
  const q = useQuote(symbol);
  renders.set(symbol, count(symbol) + 1);
  return <span data-symbol={symbol}>{q ? q.price : '-'}</span>;
}

function State() {
  const state = useConnectionState();
  renders.set('state', count('state') + 1);
  return <output>{state}</output>;
}

let frames: Array<() => void> = [];
let market: Market;
let root: Root;
let container: HTMLElement;

const frame = () =>
  act(() => {
    for (const cb of frames.splice(0)) cb();
  });

beforeEach(() => {
  renders.clear();
  FakeSocket.reset();
  frames = [];
  const store = new QuoteStore((cb) => {
    frames.push(cb);
    return () => {};
  });
  const socket = new MarketSocket({
    url: 'ws://test/ws?v=1',
    createSocket: (url) => new FakeSocket(url),
    onQuotes: (q, source) => store.apply(q, source),
    network: { isOnline: () => true, subscribe: () => () => {} },
    rowsPerTick: 100,
  });
  market = { socket, store };
  socket.start();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('React layer', () => {
  it('shares one socket between 50 consumers', async () => {
    await act(async () => {
      root.render(
        <StrictMode>
          <MarketProvider market={market}>
            {Array.from({ length: 50 }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: static test list
              <Price key={i} symbol="AAPL" />
            ))}
          </MarketProvider>
        </StrictMode>,
      );
    });
    expect(FakeSocket.instances).toHaveLength(1);
    act(() => FakeSocket.last.hello());
    expect(FakeSocket.last.sent).toEqual([{ type: 'subscribe', symbols: ['AAPL'] }]);
  });

  it('re-renders only consumers of the symbol that changed', async () => {
    await act(async () => {
      root.render(
        <MarketProvider market={market}>
          <Price symbol="AAPL" />
          <Price symbol="MSFT" />
        </MarketProvider>,
      );
    });
    act(() => FakeSocket.last.hello());
    act(() => FakeSocket.last.receive({ type: 'snapshot', quotes: [quote('AAPL', 1, 1)] }));
    frame();
    const aapl = count('AAPL');
    const msft = count('MSFT');
    act(() => FakeSocket.last.receive({ type: 'quotes', seq: 1, quotes: [quote('MSFT', 9, 2)] }));
    frame();
    expect(count('AAPL')).toBe(aapl);
    expect(count('MSFT')).toBe(msft + 1);
    expect(container.querySelector('[data-symbol="MSFT"]')?.textContent).toBe('9');
  });

  it('re-renders only state readers when the connection state changes', async () => {
    await act(async () => {
      root.render(
        <MarketProvider market={market}>
          <State />
          <Price symbol="AAPL" />
        </MarketProvider>,
      );
    });
    act(() => FakeSocket.last.hello());
    const aapl = count('AAPL');
    expect(container.querySelector('output')?.textContent).toBe('live');
    act(() => FakeSocket.last.serverClose());
    expect(container.querySelector('output')?.textContent).toBe('reconnecting');
    expect(count('AAPL')).toBe(aapl);
  });

  it('keeps showing the last quote when the connection drops', async () => {
    await act(async () => {
      root.render(
        <MarketProvider market={market}>
          <Price symbol="AAPL" />
        </MarketProvider>,
      );
    });
    act(() => FakeSocket.last.hello());
    act(() => FakeSocket.last.receive({ type: 'snapshot', quotes: [quote('AAPL', 42, 1)] }));
    frame();
    expect(container.querySelector('[data-symbol="AAPL"]')?.textContent).toBe('42');
    act(() => FakeSocket.last.serverClose());
    frame();
    expect(container.querySelector('[data-symbol="AAPL"]')?.textContent).toBe('42');
  });
});

// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSocket, quote } from './fakeSocket.ts';
import {
  type Market,
  MarketProvider,
  useActivityCounters,
  useOfflineReason,
  useQuote,
  useTickRate,
} from './market.tsx';
import { MarketSocket } from './marketSocket.ts';
import { createDecodeStats } from './protocol/decode.ts';
import { QuoteStore } from './quoteStore.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let frames: Array<() => void> = [];
let online = true;
let networkListener: ((online: boolean) => void) | null = null;
let market: Market;
let root: Root;
let container: HTMLElement;
const renders = new Map<string, number>();
const count = (key: string) => renders.get(key) ?? 0;

const frame = () =>
  act(() => {
    for (const cb of frames.splice(0)) cb();
  });

function Reader({ symbol, retain }: { symbol: string; retain: boolean }) {
  const q = useQuote(symbol, { retain });
  const key = `${symbol}:${retain}`;
  renders.set(key, count(key) + 1);
  return <span data-key={key}>{q ? q.price : '-'}</span>;
}

function Info() {
  const rate = useTickRate();
  const reason = useOfflineReason();
  return (
    <output>
      {String(rate)}|{String(reason)}
    </output>
  );
}

let counterRenders = 0;
let counters: ReturnType<typeof useActivityCounters> | undefined;

function CounterReader() {
  counters = useActivityCounters();
  counterRenders++;
  return null;
}

const sentTypes = () => FakeSocket.last.sent.map((m) => m.type);

beforeEach(() => {
  renders.clear();
  FakeSocket.reset();
  frames = [];
  online = true;
  networkListener = null;
  const store = new QuoteStore(
    (cb) => {
      frames.push(cb);
      return () => {};
    },
    { isSubscribed: (symbol) => socket.hasConsumers(symbol) },
  );
  const socket = new MarketSocket({
    rowsPerTick: 100,
    url: 'ws://test/ws?v=1',
    createSocket: (url) => new FakeSocket(url),
    onQuotes: (q, source) => store.apply(q, source),
    network: {
      isOnline: () => online,
      subscribe: (cb) => {
        networkListener = cb;
        return () => {};
      },
    },
    stats: createDecodeStats(),
    logger: { warn: () => {} },
    dev: false,
    random: () => 1,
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
  market.socket.dispose();
  market.store.dispose();
});

const render = async (ui: React.ReactNode) => {
  await act(async () => {
    root.render(<MarketProvider market={market}>{ui}</MarketProvider>);
  });
};

describe('Reading a quote without subscribing', () => {
  it('reader alone: shows the stored quote and sends nothing', async () => {
    act(() => FakeSocket.last.hello());
    act(() => FakeSocket.last.receive({ type: 'snapshot', quotes: [quote('AAPL', 7, 1)] }));
    frame();
    await render(<Reader symbol="AAPL" retain={false} />);
    expect(container.textContent).toBe('7');
    expect(FakeSocket.last.sent).toEqual([]);
  });

  it('reader next to a subscriber: both notified, unsubscribe keeps the reader', async () => {
    act(() => FakeSocket.last.hello());
    await render(
      <>
        <Reader symbol="AAPL" retain={false} />
        <Reader symbol="AAPL" retain={true} />
      </>,
    );
    expect(FakeSocket.last.sent).toEqual([{ type: 'subscribe', symbols: ['AAPL'] }]);
    act(() => FakeSocket.last.receive({ type: 'quotes', seq: 1, quotes: [quote('AAPL', 8, 2)] }));
    frame();
    expect(count('AAPL:false')).toBe(2);
    expect(count('AAPL:true')).toBe(2);
    await render(<Reader symbol="AAPL" retain={false} />);
    expect(FakeSocket.last.sent.at(-1)).toEqual({ type: 'unsubscribe', symbols: ['AAPL'] });
    expect(container.textContent).toBe('8');
    expect(sentTypes()).toEqual(['subscribe', 'unsubscribe']);
  });
});

describe('Quotes nobody watches are forgotten', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('a reader within 30 seconds shows the stored quote; after that there is none', async () => {
    act(() => FakeSocket.last.hello());
    act(() => FakeSocket.last.receive({ type: 'snapshot', quotes: [quote('AAPL', 7, 1)] }));
    frame();
    act(() => vi.advanceTimersByTime(20_000));
    await render(<Reader symbol="AAPL" retain={false} />);
    expect(container.textContent).toBe('7');
    await render(null);
    act(() => vi.advanceTimersByTime(30_000));
    await render(<Reader symbol="AAPL" retain={false} />);
    expect(container.textContent).toBe('-');
    expect(FakeSocket.last.sent).toEqual([]);
  });

  it('a forgotten stock shown again subscribes and shows its snapshot', async () => {
    act(() => FakeSocket.last.hello());
    await render(<Reader symbol="AAPL" retain={true} />);
    act(() =>
      FakeSocket.last.receive({
        type: 'snapshot',
        quotes: [{ ...quote('AAPL', 7, 1), spark: [6, 7] }],
      }),
    );
    frame();
    await render(null);
    expect(FakeSocket.last.sent.at(-1)).toEqual({ type: 'unsubscribe', symbols: ['AAPL'] });
    act(() => vi.advanceTimersByTime(30_000));
    expect(market.store.has('AAPL')).toBe(false);
    await render(<Reader symbol="AAPL" retain={true} />);
    expect(container.textContent).toBe('-');
    expect(FakeSocket.last.sent.at(-1)).toEqual({ type: 'subscribe', symbols: ['AAPL'] });
    act(() =>
      FakeSocket.last.receive({
        type: 'snapshot',
        quotes: [{ ...quote('AAPL', 9, 2), spark: [8, 9] }],
      }),
    );
    frame();
    expect(container.textContent).toBe('9');
    expect(market.store.get('AAPL')?.spark).toEqual([8, 9]);
  });

  it('keeps a quote the socket subscribes to while no row reads it', async () => {
    act(() => FakeSocket.last.hello());
    market.socket.retain('AAPL');
    act(() =>
      FakeSocket.last.receive({
        type: 'snapshot',
        quotes: [{ ...quote('AAPL', 7, 1), spark: [6, 7] }],
      }),
    );
    frame();
    act(() => vi.advanceTimersByTime(90_000));
    expect(market.store.get('AAPL')?.spark).toEqual([6, 7]);
    market.socket.release('AAPL');
    act(() => vi.advanceTimersByTime(60_000));
    expect(market.store.has('AAPL')).toBe(false);
  });

  it('keeps the prices on screen while the connection is down', async () => {
    act(() => FakeSocket.last.hello());
    await render(<Reader symbol="AAPL" retain={true} />);
    act(() => FakeSocket.last.receive({ type: 'snapshot', quotes: [quote('AAPL', 7, 1)] }));
    frame();
    act(() => FakeSocket.last.serverClose());
    act(() => vi.advanceTimersByTime(60_000));
    expect(container.textContent).toBe('7');
  });
});

describe('Activity counters', () => {
  it('counts every message, valid or not', () => {
    act(() => FakeSocket.last.hello());
    const before = market.socket.getMessageCount();
    act(() => {
      FakeSocket.last.receive({ type: 'heartbeat', ts: 1 });
      FakeSocket.last.receive({ type: 'quotes', seq: 1, quotes: [quote('AAPL', 1, 1)] });
      FakeSocket.last.receive('not json');
    });
    expect(market.socket.getMessageCount()).toBe(before + 3);
  });

  it('counts updates once per symbol with consumers, whatever their number', async () => {
    act(() => FakeSocket.last.hello());
    await render(
      <>
        <Reader symbol="AAPL" retain={false} />
        <Reader symbol="AAPL" retain={true} />
        <Reader symbol="MSFT" retain={false} />
      </>,
    );
    const before = market.store.getUpdateCount();
    act(() =>
      FakeSocket.last.receive({
        type: 'quotes',
        seq: 1,
        quotes: [quote('AAPL', 1, 1), quote('MSFT', 2, 1), quote('TSLA', 3, 1)],
      }),
    );
    frame();
    expect(market.store.getUpdateCount()).toBe(before + 2);
  });

  it('reading the counters renders nothing', async () => {
    await render(<CounterReader />);
    const before = counterRenders;
    act(() => FakeSocket.last.hello());
    counters?.messages();
    counters?.updates();
    expect(counterRenders).toBe(before);
  });
});

describe('Tick rate in effect', () => {
  it('is none before the first hello', async () => {
    await render(<Info />);
    expect(container.textContent).toBe('null|null');
  });

  it('takes the server default from hello', async () => {
    await render(<Info />);
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    expect(container.textContent).toBe('10|null');
  });

  it('is set by the app and survives a reconnect', async () => {
    await render(<Info />);
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    act(() => {
      market.socket.setTickRate(60);
    });
    expect(container.textContent).toBe('60|null');
    vi.useFakeTimers();
    act(() => FakeSocket.last.serverClose());
    act(() => {
      vi.advanceTimersByTime(600);
    });
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    vi.useRealTimers();
    expect(container.textContent).toBe('60|null');
    expect(FakeSocket.last.sent).toContainEqual(
      expect.objectContaining({ type: 'config', tickRate: 60 }),
    );
  });

  it('refuses an invalid value and notifies nobody', async () => {
    await render(<Info />);
    act(() => FakeSocket.last.hello({ tickRate: 10 }));
    let notified = 0;
    const off = market.socket.subscribeTickRate(() => notified++);
    expect(market.socket.setTickRate(0)).toBe(false);
    expect(market.socket.getTickRate()).toBe(10);
    expect(notified).toBe(0);
    off();
  });
});

describe('Why the connection is offline', () => {
  it('browser offline, then none once live again', async () => {
    await render(<Info />);
    act(() => FakeSocket.last.hello());
    online = false;
    act(() => networkListener?.(false));
    expect(market.socket.getState()).toBe('offline');
    expect(container.textContent).toContain('|browser-offline');
    online = true;
    act(() => networkListener?.(true));
    act(() => FakeSocket.last.hello());
    expect(market.socket.getState()).toBe('live');
    expect(container.textContent).toContain('|null');
  });

  it('version refused stays so when the browser comes back', async () => {
    await render(<Info />);
    act(() => FakeSocket.last.hello());
    act(() =>
      FakeSocket.last.receive({ type: 'error', code: 'unsupported_version', message: 'no' }),
    );
    expect(container.textContent).toContain('|version-refused');
    online = true;
    act(() => networkListener?.(true));
    expect(market.socket.getState()).toBe('offline');
    expect(container.textContent).toContain('|version-refused');
  });
});

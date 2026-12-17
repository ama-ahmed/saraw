// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSocket, quote } from '@/market/fakeSocket.ts';
import { createHarness, type Harness } from '@/testing/harness.tsx';
import { PriceValue } from './cells.tsx';
import { ScrollStateContext } from './flash.ts';

let h: Harness;
let animate: ReturnType<typeof vi.fn>;
let cancels: Array<ReturnType<typeof vi.fn>>;
let scrolling = false;
let reduced = false;

const price = (symbol: string, value: number, ts: number) => {
  act(() =>
    FakeSocket.last.receive({ type: 'quotes', seq: ts, quotes: [quote(symbol, value, ts)] }),
  );
  h.frame();
};

async function show(...symbols: string[]) {
  await h.render(
    <ScrollStateContext.Provider value={{ isScrolling: () => scrolling }}>
      {symbols.map((s) => (
        <PriceValue key={s} symbol={s} />
      ))}
    </ScrollStateContext.Provider>,
  );
}

beforeEach(() => {
  scrolling = false;
  reduced = false;
  cancels = [];
  animate = vi.fn(() => {
    const cancel = vi.fn();
    cancels.push(cancel);
    return { cancel };
  });
  Element.prototype.animate = animate as unknown as Element['animate'];
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        matches: query.includes('prefers-reduced-motion') ? reduced : false,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
  h = createHarness();
});

afterEach(() => {
  h.cleanup();
  vi.unstubAllGlobals();
  // biome-ignore lint/performance/noDelete: restoring the prototype
  delete (Element.prototype as { animate?: unknown }).animate;
});

describe('Price flash', () => {
  async function live() {
    await show('AAPL');
    act(() => FakeSocket.last.hello());
    price('AAPL', 231.04, 1); // first price: no flash
    expect(animate).not.toHaveBeenCalled();
  }

  it('a rise runs one animation from the gain tint to transparent over 700 ms', async () => {
    await live();
    price('AAPL', 231.1, 2);
    expect(animate).toHaveBeenCalledTimes(1);
    const [keyframes, options] = animate.mock.calls[0] ?? [];
    expect(keyframes[0].backgroundColor.toLowerCase()).toBe('#e3f6ec');
    expect(keyframes[1].backgroundColor).toBe('transparent');
    expect(options).toMatchObject({ duration: 700, easing: 'ease-out' });
  });

  it('a fall uses the loss tint', async () => {
    await live();
    price('AAPL', 230, 2);
    expect(animate.mock.calls[0]?.[0][0].backgroundColor.toLowerCase()).toBe('#fdecea');
  });

  it('reduced motion: no animation', async () => {
    reduced = true;
    await live();
    price('AAPL', 231.1, 2);
    expect(animate).not.toHaveBeenCalled();
  });

  it('not live: no animation', async () => {
    await live();
    vi.useFakeTimers();
    act(() => FakeSocket.last.serverClose());
    vi.useRealTimers();
    expect(h.market.socket.getState()).toBe('reconnecting');
    price('AAPL', 231.1, 2);
    expect(animate).not.toHaveBeenCalled();
  });

  it('while the list scrolls: no animation', async () => {
    await live();
    scrolling = true;
    price('AAPL', 231.1, 2);
    expect(animate).not.toHaveBeenCalled();
  });

  it('no flash for the first price of a row, or a row that just mounted with a price', async () => {
    act(() => FakeSocket.last.hello());
    price('AAPL', 231.04, 1);
    await show('AAPL'); // mounts with a price already stored
    expect(animate).not.toHaveBeenCalled();
    price('MSFT', 400, 2);
    await show('AAPL', 'MSFT');
    expect(animate).not.toHaveBeenCalled();
  });

  it('a new change replaces the running animation', async () => {
    await live();
    price('AAPL', 231.1, 2);
    price('AAPL', 231.2, 3);
    expect(animate).toHaveBeenCalledTimes(2);
    expect(cancels[0]).toHaveBeenCalledTimes(1);
    expect(cancels[1]).not.toHaveBeenCalled();
  });

  it('does nothing for an unchanged price', async () => {
    await live();
    price('AAPL', 231.04, 2);
    expect(animate).not.toHaveBeenCalled();
  });
});

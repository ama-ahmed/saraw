import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createShutdown } from './shutdown.ts';

describe('createShutdown', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('closes once, exits 0, and ignores later signals', async () => {
    const exit = vi.fn();
    const close = vi.fn(() => Promise.resolve());
    const shutdown = createShutdown({ close, exit, log: () => {} });
    shutdown('SIGTERM');
    shutdown('SIGINT');
    await vi.advanceTimersByTimeAsync(0);
    expect(close).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it('exits 1 after 5 seconds when close has not finished', async () => {
    const exit = vi.fn();
    const shutdown = createShutdown({ close: () => new Promise(() => {}), exit, log: () => {} });
    shutdown('SIGTERM');
    await vi.advanceTimersByTimeAsync(4_999);
    expect(exit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('exits 1 when close fails', async () => {
    const exit = vi.fn();
    const shutdown = createShutdown({
      close: () => Promise.reject(new Error('boom')),
      exit,
      log: () => {},
    });
    shutdown('SIGINT');
    await vi.advanceTimersByTimeAsync(0);
    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
  });
});

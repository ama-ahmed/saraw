import { afterEach, describe, expect, it, vi } from 'vitest';
import { livePoint, trailingThrottle } from './liveUpdate.ts';

const INTERVAL = 300_000;
const T = 1_797_600_000_000; // 10:00 of some day, a multiple of the interval
const last = { time: T / 1000, value: 100 };

describe('livePoint', () => {
  it('moves the last point for a quote in its interval', () => {
    expect(livePoint(last, INTERVAL, { ts: T + 10_000, price: 101 })).toEqual({
      time: T / 1000,
      value: 101,
    });
  });

  it('adds the point of a later interval at its start', () => {
    expect(livePoint(last, INTERVAL, { ts: T + 310_000, price: 102 })).toEqual({
      time: (T + 300_000) / 1000,
      value: 102,
    });
  });

  it('ignores a quote from before the last point', () => {
    expect(livePoint(last, INTERVAL, { ts: T - 1_000_000, price: 99 })).toBeNull();
  });

  it('moves the last point for a quote exactly at its start', () => {
    expect(livePoint(last, INTERVAL, { ts: T, price: 103 })).toEqual({
      time: T / 1000,
      value: 103,
    });
  });

  it('ignores a quote one millisecond before the last point', () => {
    expect(livePoint(last, INTERVAL, { ts: T - 1, price: 99 })).toBeNull();
  });

  it('adds a point for a quote exactly at the next interval start', () => {
    expect(livePoint(last, INTERVAL, { ts: T + INTERVAL, price: 104 })).toEqual({
      time: (T + INTERVAL) / 1000,
      value: 104,
    });
  });

  it('has nothing to move without points', () => {
    expect(livePoint(undefined, INTERVAL, { ts: T, price: 1 })).toBeNull();
  });
});

describe('trailingThrottle', () => {
  afterEach(() => vi.useRealTimers());

  it('runs once at the end of the wait, however many calls', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const throttle = trailingThrottle(fn, 250);
    for (let i = 0; i < 60; i++) throttle.call();
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(250);
    expect(fn).toHaveBeenCalledTimes(1);
    throttle.call();
    vi.advanceTimersByTime(250);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('can be cancelled', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const throttle = trailingThrottle(fn, 250);
    throttle.call();
    throttle.cancel();
    vi.advanceTimersByTime(1000);
    expect(fn).not.toHaveBeenCalled();
  });
});

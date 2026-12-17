import { describe, expect, it } from 'vitest';
import { windowFor } from './subscriptionWindow.ts';
import { onScreenRange } from './useListVirtualizer.ts';

const base = { viewportHeight: 800, rowHeight: 60, stickyHeight: 40, count: 5000 };

describe('onScreenRange', () => {
  it('top of a 1280 x 800 page with content above: 10 rows, window 0 to 19', () => {
    const range = onScreenRange({ ...base, scrollTop: 0, scrollMargin: 200 });
    expect(range).toEqual({ first: 0, last: 9 });
    expect(range && windowFor(range, 5000)).toEqual({ start: 0, end: 19 });
  });

  it('the sticky header covers the first row', () => {
    expect(onScreenRange({ ...base, scrollTop: 220, scrollMargin: 200 })).toEqual({
      first: 1,
      last: 13,
    });
  });

  it('the middle of a 5,000-row list', () => {
    expect(onScreenRange({ ...base, scrollTop: 150_200, scrollMargin: 200 })).toEqual({
      first: 2500,
      last: 2513,
    });
  });

  it('the last row at the bottom', () => {
    const scrollTop = 200 + 5000 * 60 - 800;
    expect(onScreenRange({ ...base, scrollTop, scrollMargin: 200 })).toEqual({
      first: 4987,
      last: 4999,
    });
  });

  it('an empty list', () => {
    expect(onScreenRange({ ...base, count: 0, scrollTop: 0, scrollMargin: 200 })).toBeNull();
  });

  it('a list entirely below the viewport', () => {
    expect(onScreenRange({ ...base, scrollTop: 0, scrollMargin: 900 })).toBeNull();
  });
});

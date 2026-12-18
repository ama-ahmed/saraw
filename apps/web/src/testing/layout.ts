import { vi } from 'vitest';

/**
 * happy-dom has no layout, so every box is 0 px high. The desktop table scrolls inside its own
 * box and reads that box's size: this gives every element the same `clientWidth` and
 * `clientHeight`, as a 1280 x 800 window would leave the table box. Call `vi.restoreAllMocks()`
 * afterwards.
 */
export function stubBoxSize(height = 560, width = 1200): void {
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(height);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
}

import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { type RefObject, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Stock } from '@/market/protocol/schemas.ts';
import type { ScrollState } from './flash.ts';
import type { VisibleRange } from './subscriptionWindow.ts';

/** Rows rendered beyond the viewport. Subscriptions are decided separately. */
const OVERSCAN = 4;

export interface OnScreenInput {
  scrollTop: number;
  viewportHeight: number;
  /** Page offset of the first row. */
  scrollMargin: number;
  /** Height of a sticky header that covers the top of the viewport. */
  stickyHeight: number;
  rowHeight: number;
  count: number;
}

/**
 * The rows actually on screen, from the scroll position and fixed row height: not those under
 * the content above the list or under the sticky header. Null when none is on screen.
 * No layout reads.
 */
export function onScreenRange(input: OnScreenInput): VisibleRange | null {
  const { scrollTop, viewportHeight, scrollMargin, stickyHeight, rowHeight, count } = input;
  if (count <= 0 || rowHeight <= 0) return null;
  const first = Math.max(0, Math.floor((scrollTop + stickyHeight - scrollMargin) / rowHeight));
  const last = Math.min(
    count - 1,
    Math.ceil((scrollTop + viewportHeight - scrollMargin) / rowHeight) - 1,
  );
  return last >= first ? { first, last } : null;
}

/** Where the rows start on the page, kept up to date when the page above them changes. */
/** Null until measured: no subscription window may be decided before the margin is known. */
function useScrollMargin(bodyRef: RefObject<HTMLElement | null>): number | null {
  const [margin, setMargin] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = bodyRef.current;
    if (!element) return;
    const measure = () => {
      const top = Math.round(element.getBoundingClientRect().top + window.scrollY);
      setMargin((current) => (current === top ? current : top));
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(document.documentElement);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [bodyRef]);
  return margin;
}

/** The window virtualizer with fixed row heights, and what the table and cards need from it. */
export function useListVirtualizer(
  rows: readonly Stock[],
  rowHeight: number,
  bodyRef: RefObject<HTMLElement | null>,
  stickyHeight = 0,
) {
  const measuredMargin = useScrollMargin(bodyRef);
  const scrollMargin = measuredMargin ?? 0;
  const estimateSize = useCallback(() => rowHeight, [rowHeight]);
  const getItemKey = useCallback((index: number) => rows[index]?.symbol ?? index, [rows]);
  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize,
    getItemKey,
    overscan: OVERSCAN,
    scrollMargin,
    initialRect: { width: window.innerWidth, height: window.innerHeight },
  });

  const items = virtualizer.getVirtualItems();
  const first = items[0];
  const last = items.at(-1);
  const paddingTop = first ? first.start - scrollMargin : 0;
  const paddingBottom = last ? virtualizer.getTotalSize() - (last.end - scrollMargin) : 0;

  const virtualizerRef = useRef(virtualizer);
  virtualizerRef.current = virtualizer;
  const scrollState = useMemo<ScrollState>(
    () => ({ isScrolling: () => virtualizerRef.current.isScrolling }),
    [],
  );

  const hasOffset = virtualizer.scrollOffset ?? 0;
  const onScreen =
    measuredMargin === null
      ? null
      : onScreenRange({
          scrollTop: hasOffset,
          viewportHeight: virtualizer.scrollRect?.height ?? window.innerHeight,
          scrollMargin,
          stickyHeight,
          rowHeight,
          count: rows.length,
        });
  const firstOnScreen = onScreen?.first;
  const lastOnScreen = onScreen?.last;
  const visible = useMemo<VisibleRange | null>(
    () =>
      firstOnScreen === undefined || lastOnScreen === undefined
        ? null
        : { first: firstOnScreen, last: lastOnScreen },
    [firstOnScreen, lastOnScreen],
  );

  return { items, paddingTop, paddingBottom, scrollState, visible };
}

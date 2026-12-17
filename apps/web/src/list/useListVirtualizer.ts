import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { type RefObject, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Stock } from '@/market/protocol/schemas.ts';
import type { ScrollState } from './flash.ts';
import type { VisibleRange } from './subscriptionWindow.ts';

/** Rows rendered beyond the viewport. Subscriptions are decided separately. */
const OVERSCAN = 4;

/** Where the rows start on the page, kept up to date when the page above them changes. */
function useScrollMargin(bodyRef: RefObject<HTMLElement | null>): number {
  const [margin, setMargin] = useState(0);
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
) {
  const scrollMargin = useScrollMargin(bodyRef);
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

  const startIndex = virtualizer.range?.startIndex;
  const endIndex = virtualizer.range?.endIndex;
  const visible = useMemo<VisibleRange | null>(
    () =>
      startIndex === undefined || endIndex === undefined
        ? null
        : { first: startIndex, last: endIndex },
    [startIndex, endIndex],
  );

  return { items, paddingTop, paddingBottom, scrollState, visible };
}

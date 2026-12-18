import { createContext, type RefObject, useContext, useEffect, useRef } from 'react';
import { useMarketHandle } from '@/market/market.tsx';

export const FLASH_MS = 700;

/** What the list tells its cells about scrolling, without re-rendering them. */
export interface ScrollState {
  isScrolling: () => boolean;
}

export const ScrollStateContext = createContext<ScrollState>({ isScrolling: () => false });

// Fallbacks match docs/design.md; the real values are read from the CSS variables once.
const tints = { up: '#E3F6EC', down: '#FDECEA' };
let tintsRead = false;

function readTints(): typeof tints {
  if (!tintsRead && typeof document !== 'undefined') {
    tintsRead = true;
    const style = getComputedStyle(document.documentElement);
    tints.up = style.getPropertyValue('--gain-tint').trim() || tints.up;
    tints.down = style.getPropertyValue('--loss-tint').trim() || tints.down;
  }
  return tints;
}

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Flashes the element when `price` changes: gain tint for a rise, loss tint for a fall, fading
 * out over 700 ms with the Web Animations API (no React state). No flash for a first price,
 * for reduced motion, when the connection is not live, or while the list scrolls.
 */
export function usePriceFlash(ref: RefObject<HTMLElement | null>, price: number | undefined) {
  const { socket } = useMarketHandle();
  const scroll = useContext(ScrollStateContext);
  const previous = useRef<number | undefined>(undefined);
  const animation = useRef<Animation | null>(null);

  useEffect(() => {
    const before = previous.current;
    previous.current = price;
    if (before === undefined || price === undefined || before === price) return;
    const element = ref.current;
    if (!element || typeof element.animate !== 'function') return;
    if (prefersReducedMotion() || socket.getState() !== 'live' || scroll.isScrolling()) return;
    animation.current?.cancel();
    const tint = readTints()[price > before ? 'up' : 'down'];
    animation.current = element.animate(
      [{ backgroundColor: tint }, { backgroundColor: 'transparent' }],
      { duration: FLASH_MS, easing: 'ease-out' },
    );
    // A cancelled animation rejects `finished`; browsers mark that handled, happy-dom does not.
    animation.current.finished?.catch(() => {});
  });

  useEffect(
    () => () => {
      animation.current?.cancel();
      animation.current = null;
    },
    [],
  );
}

/**
 * Tints an element once, as a price flash does, for a new item such as a live tick. Same rules:
 * nothing under reduced motion or when the connection is not live.
 */
export function flashOnce(element: HTMLElement | null, up: boolean, live: boolean): void {
  if (!element || typeof element.animate !== 'function') return;
  if (prefersReducedMotion() || !live) return;
  const tint = readTints()[up ? 'up' : 'down'];
  element
    .animate([{ backgroundColor: tint }, { backgroundColor: 'transparent' }], {
      duration: FLASH_MS,
      easing: 'ease-out',
    })
    .finished?.catch(() => {});
}

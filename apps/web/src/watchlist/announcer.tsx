import { useSyncExternalStore } from 'react';

let text = '';
let frame = 0;
const listeners = new Set<() => void>();

function set(next: string) {
  text = next;
  for (const listener of [...listeners]) listener();
}

/**
 * Says something through the polite live region. The text is cleared first and set on the
 * next frame, so the same sentence twice in a row is announced twice.
 */
export function announce(message: string): void {
  cancelAnimationFrame(frame);
  set('');
  frame = requestAnimationFrame(() => set(message));
}

/** Clears the message and any pending one. For tests. */
export function resetAnnouncer(): void {
  cancelAnimationFrame(frame);
  set('');
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const getText = () => text;

/** One visually hidden polite live region for the whole app. Render it once, outside routes. */
export function Announcer() {
  const message = useSyncExternalStore(subscribe, getText, getText);
  return (
    <div role="status" aria-live="polite" aria-atomic="true" data-announcer className="sr-only">
      {message}
    </div>
  );
}

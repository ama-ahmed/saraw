import { act } from 'react';
import { waitFor } from './harness.tsx';

/** The open Stream settings panel, or null. It renders in a portal, outside the harness. */
export const panel = (): HTMLElement | null => document.querySelector('[role="dialog"]');

/** Presses "Stream settings" and waits for the panel. */
export async function openSettings(container: HTMLElement): Promise<HTMLElement> {
  const trigger = [...container.querySelectorAll('button')].find((b) =>
    b.textContent?.includes('Stream settings'),
  );
  if (!trigger) throw new Error('no Stream settings button');
  act(() => trigger.click());
  return waitFor(() => {
    const dialog = panel();
    if (!dialog) throw new Error('the panel did not open');
    return dialog;
  });
}

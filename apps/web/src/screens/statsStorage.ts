const KEY = 'mini-trading-app:stats-panel';

/** The stats panel's on/off choice lives for the browser session. */
export function readStatsOn(storage?: Pick<Storage, 'getItem'>): boolean {
  try {
    return (storage ?? sessionStorage).getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function writeStatsOn(on: boolean, storage?: Pick<Storage, 'setItem'>): void {
  try {
    (storage ?? sessionStorage).setItem(KEY, on ? '1' : '0');
  } catch {
    // storage is not available: the choice just is not kept
  }
}

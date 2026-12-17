import { useWatchlistPersistence } from './watchlist.tsx';

/** One muted line when the watchlist cannot be saved in this browser. No banner, no alert. */
export function StorageNote() {
  if (useWatchlistPersistence() !== 'memory') return null;
  return (
    <p className="mt-2 mb-4 text-[13px] leading-[18px] text-muted-foreground">
      Your watchlist can't be saved in this browser. It lasts until you reload or close the page.
    </p>
  );
}

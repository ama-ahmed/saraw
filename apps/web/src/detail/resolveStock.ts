import { type Stock, SYMBOL_PATTERN } from '@/market/protocol/schemas.ts';

export type StockView =
  { kind: 'known'; stock: Stock } | { kind: 'loading' } | { kind: 'failed' } | { kind: 'unknown' };

export interface StockListState {
  data: readonly Stock[] | undefined;
  /** When `data` was fetched from the server (a restored cache keeps its old time). */
  dataUpdatedAt: number;
  isError: boolean;
}

/**
 * What the page knows about its stock. The stock is *unknown* only when the server said so:
 * the history answered 404, or a list fetched during this page load does not hold the symbol,
 * or the symbol could never be one. A cached list without it means "wait".
 */
export function resolveStock(
  symbol: string,
  list: StockListState,
  historyNotFound: boolean,
  appStartedAt: number,
): StockView {
  if (!SYMBOL_PATTERN.test(symbol)) return { kind: 'unknown' };
  const stock = list.data?.find((item) => item.symbol === symbol);
  if (stock) return { kind: 'known', stock };
  if (historyNotFound) return { kind: 'unknown' };
  if (list.data)
    return list.dataUpdatedAt >= appStartedAt ? { kind: 'unknown' } : { kind: 'loading' };
  return list.isError ? { kind: 'failed' } : { kind: 'loading' };
}

/** When this page load of the app started. */
export const APP_STARTED_AT = Date.now();

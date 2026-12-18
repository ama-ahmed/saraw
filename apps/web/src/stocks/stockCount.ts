import { useSearch } from 'wouter';

/** The list sizes the toolbar offers (docs/api/rest.md, "List size"). */
export const STOCK_COUNTS = [151, 1000, 5000, 20000] as const;
export type StockCount = (typeof STOCK_COUNTS)[number];
export const DEFAULT_STOCK_COUNT: StockCount = 151;

const NAMES = new Set<string>(STOCK_COUNTS.map(String));

/**
 * The stock count in an address's query, and whether an unusable `stocks` has to be removed
 * from it: a value other than the four sizes, or a repeated `stocks`.
 */
export function readStocks(search: string): { count: StockCount; dirty: boolean } {
  const raw = new URLSearchParams(search).getAll('stocks');
  if (raw.length === 0) return { count: DEFAULT_STOCK_COUNT, dirty: false };
  const [only] = raw;
  if (raw.length === 1 && only !== undefined && NAMES.has(only)) {
    return { count: Number(only) as StockCount, dirty: false };
  }
  return { count: DEFAULT_STOCK_COUNT, dirty: true };
}

/** The stock count of the address being shown. */
export function useStockCount(): StockCount {
  return readStocks(useSearch()).count;
}

/** `?stocks=N` for a link that keeps the count, or '' for the default. */
export function stocksSuffix(count: StockCount, prefix: '?' | '&' = '?'): string {
  return count === DEFAULT_STOCK_COUNT ? '' : `${prefix}stocks=${count}`;
}

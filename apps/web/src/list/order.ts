import type { Stock } from '@/market/protocol/schemas.ts';

export type SortKey = 'symbol' | 'sector';
export type SortDirection = 'asc' | 'desc';
export interface Sort {
  key: SortKey;
  direction: SortDirection;
}

export const DEFAULT_SORT: Sort = { key: 'symbol', direction: 'asc' };

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export interface StockIndex {
  /** Lowercase `symbol\nname` per stock, in the order of `byIndex`. */
  haystacks: readonly string[];
  stocks: readonly Stock[];
  /** Positions into `stocks`, ready to walk. */
  orders: Record<'symbolAsc' | 'symbolDesc' | 'sectorAsc' | 'sectorDesc', readonly number[]>;
}

/** Computed once per list: the search text of each stock and the four orders. */
export function buildIndex(stocks: readonly Stock[]): StockIndex {
  const haystacks = stocks.map((s) => `${s.symbol}\n${s.name}`.toLowerCase());
  const positions = stocks.map((_, i) => i);
  const at = (i: number): Stock => stocks[i] as Stock;
  const symbolAsc = [...positions].sort((a, b) => compare(at(a).symbol, at(b).symbol));
  const sectorAsc = [...positions].sort(
    (a, b) => compare(at(a).sector, at(b).sector) || compare(at(a).symbol, at(b).symbol),
  );
  // Z to A by sector keeps symbol order inside a sector.
  const sectorDesc = [...positions].sort(
    (a, b) => compare(at(b).sector, at(a).sector) || compare(at(a).symbol, at(b).symbol),
  );
  return {
    haystacks,
    stocks,
    orders: { symbolAsc, symbolDesc: [...symbolAsc].reverse(), sectorAsc, sectorDesc },
  };
}

export function normalizeQuery(query: string): string {
  return query.trim().toLowerCase();
}

/** The stocks to show: filtered by the search text, in the chosen order. */
export function selectStocks(index: StockIndex, sort: Sort, query: string): Stock[] {
  const order =
    index.orders[
      sort.key === 'symbol'
        ? sort.direction === 'asc'
          ? 'symbolAsc'
          : 'symbolDesc'
        : sort.direction === 'asc'
          ? 'sectorAsc'
          : 'sectorDesc'
    ];
  const needle = normalizeQuery(query);
  const result: Stock[] = [];
  for (const position of order) {
    if (needle === '' || index.haystacks[position]?.includes(needle)) {
      result.push(index.stocks[position] as Stock);
    }
  }
  return result;
}

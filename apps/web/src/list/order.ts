import type { RankBy, Stock } from '@/market/protocol/schemas.ts';

/** Sorts by a live value: the order comes from the server's `rank`, not from the browser. */
export type RankKey = RankBy;
export type SortKey = 'symbol' | 'sector' | 'marketCap' | RankKey;
export type SortDirection = 'asc' | 'desc';
export interface Sort {
  key: SortKey;
  direction: SortDirection;
}

export const DEFAULT_SORT: Sort = { key: 'symbol', direction: 'asc' };

export function isRankKey(key: SortKey): key is RankKey {
  return key === 'price' || key === 'change' || key === 'changePercent' || key === 'volume';
}

/** A header's first press: high to low for a number, A to Z for text. */
export function firstDirection(key: SortKey): SortDirection {
  return isRankKey(key) || key === 'marketCap' ? 'desc' : 'asc';
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export interface StockIndex {
  /** Lowercase `symbol\nname` per stock, in the order of `byIndex`. */
  haystacks: readonly string[];
  stocks: readonly Stock[];
  /** Position in `stocks` of each symbol. */
  positionOf: ReadonlyMap<string, number>;
  /** Positions into `stocks`, ready to walk. */
  orders: Record<
    'symbolAsc' | 'symbolDesc' | 'sectorAsc' | 'sectorDesc' | 'capDesc' | 'capAsc',
    readonly number[]
  >;
  /** The sectors of the list, A to Z. */
  sectors: readonly string[];
}

/** Computed once per list: the search text of each stock, its position and the four orders. */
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
  // High to low by market cap; a stock without one goes last in either direction.
  const capOf = (i: number): number => at(i).marketCap ?? 0;
  const capDesc = [...symbolAsc].sort((a, b) => capOf(b) - capOf(a));
  const capKnown = capDesc.filter((i) => capOf(i) > 0);
  const capAsc = [...capKnown.reverse(), ...capDesc.filter((i) => capOf(i) <= 0)];
  return {
    haystacks,
    sectors: [...new Set(stocks.map((s) => s.sector))].sort(compare),
    stocks,
    positionOf: new Map(stocks.map((s, i) => [s.symbol, i])),
    orders: {
      symbolAsc,
      symbolDesc: [...symbolAsc].reverse(),
      sectorAsc,
      sectorDesc,
      capDesc,
      capAsc,
    },
  };
}

export function normalizeQuery(query: string): string {
  return query.trim().toLowerCase();
}

/** The order of a symbol or sector sort; null for a sort by a live value (see `rankedOrder`). */
export function staticOrder(index: StockIndex, sort: Sort): readonly number[] | null {
  if (sort.key === 'symbol') {
    return sort.direction === 'asc' ? index.orders.symbolAsc : index.orders.symbolDesc;
  }
  if (sort.key === 'sector') {
    return sort.direction === 'asc' ? index.orders.sectorAsc : index.orders.sectorDesc;
  }
  if (sort.key === 'marketCap') {
    return sort.direction === 'desc' ? index.orders.capDesc : index.orders.capAsc;
  }
  return null;
}

/**
 * The order of a `rank` (symbols in ascending order of a value) as positions of the index:
 * the ranked stocks, reversed for high to low, then the stocks the rank does not hold in symbol
 * order. Symbols not in the list, and repeats, are skipped. One pass, no sorting.
 */
export function rankedOrder(
  index: StockIndex,
  symbols: readonly string[],
  direction: SortDirection,
): number[] {
  const placed = new Uint8Array(index.stocks.length);
  const order: number[] = [];
  for (const symbol of symbols) {
    const position = index.positionOf.get(symbol);
    if (position === undefined || placed[position]) continue;
    placed[position] = 1;
    order.push(position);
  }
  if (direction === 'desc') order.reverse();
  for (const position of index.orders.symbolAsc) {
    if (!placed[position]) order.push(position);
  }
  return order;
}

/** The stocks to show: filtered by the search text, in the chosen symbol or sector order. */
export function selectStocks(
  index: StockIndex,
  sort: Sort,
  query: string,
  sector: string | null = null,
): Stock[] {
  return selectInOrder(index, staticOrder(index, sort) ?? index.orders.symbolAsc, query, sector);
}

/**
 * The stocks at `order`'s positions that match the search text and, when given, the sector, in
 * that order.
 */
export function selectInOrder(
  index: StockIndex,
  order: readonly number[],
  query: string,
  sector: string | null = null,
): Stock[] {
  const needle = normalizeQuery(query);
  const result: Stock[] = [];
  for (const position of order) {
    if (needle !== '' && !index.haystacks[position]?.includes(needle)) continue;
    const stock = index.stocks[position] as Stock;
    if (sector !== null && stock.sector !== sector) continue;
    result.push(stock);
  }
  return result;
}

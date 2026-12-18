import { useQuery } from '@tanstack/react-query';
import { useStockCount } from './stockCount.ts';
import { stocksQuery } from './stocksQuery.ts';

/** The stock list of the size in the address. */
export function useStocks() {
  return useQuery(stocksQuery(useStockCount()));
}

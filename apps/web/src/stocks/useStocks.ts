import { useQuery } from '@tanstack/react-query';
import { stocksQuery } from './stocksQuery.ts';

export function useStocks() {
  return useQuery(stocksQuery);
}

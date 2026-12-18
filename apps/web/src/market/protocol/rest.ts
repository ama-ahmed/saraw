import { apiUrl } from '../address.ts';
import { STOCKS_PATH, Stock, StocksEnvelope } from './schemas.ts';

export interface RestStats {
  /** Stock entries dropped because they were invalid or repeated a symbol. */
  invalidStocks: number;
}

export const restStats: RestStats = { invalidStocks: 0 };

export class StocksError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'StocksError';
  }
}

/** Keeps the valid entries (dropping and counting the rest). Throws when there is no list. */
export function parseStocks(json: unknown, stats: RestStats = restStats): Stock[] {
  const envelope = StocksEnvelope.safeParse(json);
  if (!envelope.success) throw new StocksError('The response has no stocks list');
  const seen = new Set<string>();
  const stocks: Stock[] = [];
  for (const item of envelope.data.stocks) {
    const parsed = Stock.safeParse(item);
    if (!parsed.success || seen.has(parsed.data.symbol)) {
      stats.invalidStocks++;
      continue;
    }
    seen.add(parsed.data.symbol);
    stocks.push(parsed.data);
  }
  return stocks;
}

/**
 * GET /api/stocks?count=N: the first `count` stocks of the server's universe. Throws on a
 * network error, a status other than 2xx or an unusable body. Shows the stocks it receives:
 * an older server ignores `count` and answers its whole list.
 */
export async function fetchStocks(
  count: number,
  signal?: AbortSignal,
  fetchFn: typeof fetch = (input, init) => fetch(input, init),
): Promise<Stock[]> {
  const response = await fetchFn(apiUrl(`${STOCKS_PATH}?count=${count}`), { signal });
  if (!response.ok)
    throw new StocksError(`GET ${STOCKS_PATH} answered ${response.status}`, response.status);
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new StocksError('The response is not JSON');
  }
  return parseStocks(json);
}

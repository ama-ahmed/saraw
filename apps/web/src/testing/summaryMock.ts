import { jsonResponse } from './harness.tsx';

/** `GET /api/stocks/{symbol}`, with nothing after the symbol (not the history). */
const SUMMARY_URL = /\/api\/stocks\/([^/?]+)(?:\?.*)?$/;

export interface MockRange {
  first: number;
  low: number;
  high: number;
}

/** The figures every range gets unless a test says otherwise. */
export const MOCK_RANGE: MockRange = { first: 100, low: 100, high: 102.5 };

/** The symbol of a one-stock request, or undefined for any other URL. */
export function summarySymbol(url: string): string | undefined {
  const match = SUMMARY_URL.exec(url);
  return match ? decodeURIComponent(match[1] as string) : undefined;
}

/**
 * A server answer for `GET /api/stocks/{symbol}` built from the test's stocks: the stock with
 * four ranges, or a 404 when the stocks do not hold it. Undefined for any other URL.
 */
export function summaryResponse(
  url: string,
  stocks: readonly ({ symbol: string } & Record<string, unknown>)[],
  ranges: Partial<Record<'1D' | '1W' | '1M' | '1Y', MockRange>> = {},
): Response | undefined {
  const symbol = summarySymbol(url);
  if (symbol === undefined) return undefined;
  const stock = stocks.find((s) => s.symbol === symbol);
  if (!stock) {
    return jsonResponse({ code: 'not_found', message: `No stock with the symbol ${symbol}` }, 404);
  }
  return jsonResponse({
    ...stock,
    ranges: {
      '1D': ranges['1D'] ?? MOCK_RANGE,
      '1W': ranges['1W'] ?? MOCK_RANGE,
      '1M': ranges['1M'] ?? MOCK_RANGE,
      '1Y': ranges['1Y'] ?? MOCK_RANGE,
    },
  });
}

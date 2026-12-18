import { buildUniverse, parseStockCount, type Stock, UNIVERSE_SIZE } from './market/universe.ts';
import { parseCorsOrigin } from './rest/cors.ts';

export interface Settings {
  port: number;
  host: string;
  corsOrigin: string | undefined;
  /** The 20,000 stocks the server simulates. */
  universe: readonly Stock[];
  /** Size of the default list (`STOCK_COUNT`). */
  stockCount: number;
}

export type SettingsResult = { ok: true; settings: Settings } | { ok: false; problems: string[] };

export const DEFAULT_PORT = 8080;
export const DEFAULT_HOST = '127.0.0.1';

function parsePort(raw: string | undefined): number {
  if (raw === undefined) return DEFAULT_PORT;
  const port = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isInteger(port) || port > 65_535) {
    throw new Error(`Invalid PORT "${raw}": PORT must be a whole number from 0 to 65535`);
  }
  return port;
}

function parseHost(raw: string | undefined): string {
  if (raw === undefined) return DEFAULT_HOST;
  if (raw.trim() === '') {
    throw new Error(
      `Invalid HOST "${raw}": HOST must be an address to listen on, such as 127.0.0.1 or 0.0.0.0`,
    );
  }
  return raw.trim();
}

/** Reads PORT, HOST, CORS_ORIGIN and STOCK_COUNT. Every unusable one is listed, one line each. */
export function readSettings(env: Record<string, string | undefined>): SettingsResult {
  const problems: string[] = [];
  const attempt = <T>(read: () => T): T | undefined => {
    try {
      return read();
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
      return undefined;
    }
  };
  const port = attempt(() => parsePort(env.PORT));
  const host = attempt(() => parseHost(env.HOST));
  const corsOrigin = attempt(() => parseCorsOrigin(env.CORS_ORIGIN));
  const count = attempt(() => parseStockCount(env.STOCK_COUNT));
  if (problems.length > 0 || port === undefined || host === undefined || count === undefined) {
    return { ok: false, problems };
  }
  return {
    ok: true,
    settings: { port, host, corsOrigin, universe: buildUniverse(UNIVERSE_SIZE), stockCount: count },
  };
}

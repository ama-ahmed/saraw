// The server's own copy of the price socket contract (docs/api/socket.md, protocol version 1).
// Client messages are validated with zod (tolerant: unknown fields are dropped, never an
// error). Server messages are plain types: we build them, so we do not parse them.
import { z } from 'zod';

export const PROTOCOL_VERSION = 1;
export const SUPPORTED_VERSIONS: readonly number[] = [1];

export const LIMITS = {
  defaultTickRate: 10,
  minTickRate: 1,
  maxTickRate: 60,
  minRowsPerTick: 1,
  maxRowsPerTick: 100,
  defaultRowsPerTick: 100,
  maxBreadth: 20_000,
  breadthIntervalMs: 1_000,
  maxRankCount: 20_000,
  maxSummary: 20_000,
  summaryIntervalMs: 1_000,
  rankIntervalMs: 1_000,
  heartbeatMs: 5_000,
  maxSymbolsPerMessage: 1_000,
  maxSymbolsPerConnection: 1_000,
  maxClientMessageBytes: 65_536,
  slowClientBufferedBytes: 1_048_576,
  unsupportedVersionCloseCode: 4_000,
} as const;

export const SYMBOL_PATTERN = /^[A-Z][A-Z0-9.]{0,9}$/;

export const ERROR_CODES = [
  'unsupported_version',
  'invalid_json',
  'invalid_message',
  'unknown_type',
  'unknown_symbol',
  'too_many_symbols',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const RANK_BY = ['price', 'change', 'changePercent', 'volume'] as const;
export type RankBy = (typeof RANK_BY)[number];

const SymbolText = z.string().regex(SYMBOL_PATTERN);
const Symbols = z.array(SymbolText).min(1).max(LIMITS.maxSymbolsPerMessage);

export const SubscribeMessage = z.object({ type: z.literal('subscribe'), symbols: Symbols });
export const UnsubscribeMessage = z.object({ type: z.literal('unsubscribe'), symbols: Symbols });
export const ConfigMessage = z.object({
  type: z.literal('config'),
  tickRate: z.number().int().min(LIMITS.minTickRate).max(LIMITS.maxTickRate),
  // Optional stream settings. A field present with a wrong type (null included) refuses the
  // whole message; zod checks every field before the connection applies any.
  paused: z.boolean().optional(),
  rowsPerTick: z.number().int().min(LIMITS.minRowsPerTick).max(LIMITS.maxRowsPerTick).optional(),
  breadth: z.number().int().min(0).max(LIMITS.maxBreadth).optional(),
  rankBy: z.enum(RANK_BY).optional(),
  rankCount: z.number().int().min(0).max(LIMITS.maxRankCount).optional(),
  summary: z.number().int().min(0).max(LIMITS.maxSummary).optional(),
});

export const ClientMessage = z.discriminatedUnion('type', [
  SubscribeMessage,
  UnsubscribeMessage,
  ConfigMessage,
]);
export type SubscribeMessage = z.infer<typeof SubscribeMessage>;
export type UnsubscribeMessage = z.infer<typeof UnsubscribeMessage>;
export type ConfigMessage = z.infer<typeof ConfigMessage>;
export type ClientMessage = z.infer<typeof ClientMessage>;

export const CLIENT_MESSAGE_TYPES: readonly string[] = ['subscribe', 'unsubscribe', 'config'];

/** The `breadth` message (docs/api/socket.md). The server builds it; tests parse it with this. */
export const BreadthMessage = z.object({
  type: z.literal('breadth'),
  count: z.number().int().min(1).max(LIMITS.maxBreadth),
  advancing: z.number().int().min(0),
  declining: z.number().int().min(0),
  unchanged: z.number().int().min(0),
  ts: z.number().int(),
});

/** The `rank` message (docs/api/socket.md). The server builds it; tests parse it with this. */
export const RankMessage = z
  .object({
    type: z.literal('rank'),
    by: z.enum(RANK_BY),
    count: z.number().int().min(1).max(LIMITS.maxRankCount),
    symbols: z.array(SymbolText),
    ts: z.number().int(),
  })
  .refine((m) => m.symbols.length === m.count, { message: 'symbols.length must equal count' });

export interface Quote {
  symbol: string;
  price: number;
  change: number;
  changePercent: number;
  ts: number;
  /** Lowest price since the server started (the reference price included). */
  low: number;
  /** Highest price since the server started (the reference price included). */
  high: number;
  /** Shares traded since the server started (simulated), whole, never decreasing. */
  volume: number;
  /** Only in a `snapshot`: 32 prices of the 1D history, oldest first, the last equal to `price`. */
  spark?: number[];
}

export interface SectorSummary {
  sector: string;
  count: number;
  advancing: number;
  declining: number;
  changePercent: number;
}
export interface Mover {
  symbol: string;
  changePercent: number;
}
export interface Active {
  symbol: string;
  volume: number;
  averageVolume: number;
}

/** What `summary` carries besides its type and time (docs/api/socket.md). */
export interface SummaryData {
  count: number;
  sectors: SectorSummary[];
  gainers: Mover[];
  losers: Mover[];
  mostActive: Active[];
}

const SectorSummarySchema = z.object({
  sector: z.string().min(1),
  count: z.number().int().min(1),
  advancing: z.number().int().min(0),
  declining: z.number().int().min(0),
  changePercent: z.number(),
});
const MoverSchema = z.object({ symbol: SymbolText, changePercent: z.number() });
const ActiveSchema = z.object({
  symbol: SymbolText,
  volume: z.number().int().min(0),
  averageVolume: z.number().int().min(1),
});

/** The `summary` message (docs/api/socket.md). The server builds it; tests parse it with this. */
export const SummaryMessage = z.object({
  type: z.literal('summary'),
  count: z.number().int().min(1).max(LIMITS.maxSummary),
  sectors: z.array(SectorSummarySchema),
  gainers: z.array(MoverSchema).max(3),
  losers: z.array(MoverSchema).max(3),
  mostActive: z.array(ActiveSchema).max(5),
  ts: z.number().int(),
});

export type ServerMessage =
  | { type: 'hello'; version: number; tickRate: number; heartbeatMs: number }
  | { type: 'snapshot'; quotes: Quote[] }
  | { type: 'quotes'; seq: number; quotes: Quote[] }
  | { type: 'heartbeat'; ts: number }
  | {
      type: 'breadth';
      count: number;
      advancing: number;
      declining: number;
      unchanged: number;
      ts: number;
    }
  | { type: 'rank'; by: RankBy; count: number; symbols: readonly string[]; ts: number }
  | ({ type: 'summary'; ts: number } & SummaryData)
  | { type: 'error'; code: ErrorCode; message: string; symbols?: string[] };

export type ParsedClientMessage =
  | { ok: true; message: ClientMessage }
  | { ok: false; code: 'invalid_json' | 'invalid_message' | 'unknown_type'; message: string };

/** Turns one received frame into a client message or the documented error. */
export function parseClientFrame(data: string, isBinary: boolean): ParsedClientMessage {
  if (isBinary) {
    return { ok: false, code: 'invalid_message', message: 'Binary frames are not supported' };
  }
  let json: unknown;
  try {
    json = JSON.parse(data);
  } catch {
    return { ok: false, code: 'invalid_json', message: 'Message is not valid JSON' };
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    return { ok: false, code: 'invalid_message', message: 'Message must be a JSON object' };
  }
  const type = (json as { type?: unknown }).type;
  if (typeof type !== 'string') {
    return { ok: false, code: 'invalid_message', message: 'Message needs a string "type"' };
  }
  if (!CLIENT_MESSAGE_TYPES.includes(type)) {
    return { ok: false, code: 'unknown_type', message: `Unknown message type: ${type}` };
  }
  const result = ClientMessage.safeParse(json);
  if (!result.success) {
    return { ok: false, code: 'invalid_message', message: `Invalid ${type} message` };
  }
  return { ok: true, message: result.data };
}

// REST (docs/api/rest.md, protocol version 1). Server responses are built here, not parsed,
// so these are plain types; the code list is the documented one.
export const REST_ERROR_CODES = ['bad_request', 'not_found', 'internal_error'] as const;
export type RestErrorCode = (typeof REST_ERROR_CODES)[number];

/** One entry of `GET /api/stocks`. */
export interface StockEntry {
  symbol: string;
  name: string;
  sector: string;
  /** Simulated market cap in US dollars, a whole number above 0. */
  marketCap: number;
  /** Simulated average daily volume in shares, a whole number above 0. */
  averageVolume: number;
}

/** Body of `GET /api/stocks`. */
export interface StockListResponse {
  stocks: StockEntry[];
}

/** Body of every error under `/api`. */
export interface RestError {
  code: RestErrorCode;
  message: string;
}

// History (docs/api/rest.md, GET /api/stocks/{symbol}/history). Built here, not parsed.
export const HISTORY_RANGES = ['1D', '1W', '1M', '1Y'] as const;
export type HistoryRange = (typeof HISTORY_RANGES)[number];

/** One interval of a history: `ts` is its start (epoch ms, integer), `price` its end price. */
export interface HistoryPoint {
  ts: number;
  price: number;
}

/** Body of `GET /api/stocks/{symbol}/history`. */
export interface HistoryResponse {
  symbol: string;
  range: HistoryRange;
  intervalMs: number;
  points: HistoryPoint[];
}

/** One range's figures in `GET /api/stocks/{symbol}`: first, lowest and highest history price. */
export interface RangeFigures {
  first: number;
  low: number;
  high: number;
}

/** Body of `GET /api/stocks/{symbol}` (docs/api/rest.md): the list entry plus range figures. */
export interface StockSummaryResponse extends StockEntry {
  ranges: Record<HistoryRange, RangeFigures>;
}

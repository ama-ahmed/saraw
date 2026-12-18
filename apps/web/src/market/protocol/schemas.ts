import { z } from 'zod';

// The web app's own schemas for docs/api/socket.md (protocol version 1).
// Readers are tolerant: no `.strict()`, unknown fields are dropped by zod.

export const PROTOCOL_VERSION = 1;
export const SOCKET_PATH = '/ws';
/** Most symbols one connection may keep subscribed (docs/api/socket.md). */
export const MAX_SUBSCRIBED_SYMBOLS = 1000;
export const MIN_TICK_RATE = 1;
export const MAX_TICK_RATE = 60;
export const MIN_ROWS_PER_TICK = 1;
export const MAX_ROWS_PER_TICK = 100;
/** The server's universe: the most stocks `breadth` can count (docs/api/socket.md). */
export const MAX_BREADTH = 20_000;
/** The most stocks a `rank` can order: the server's universe (docs/api/socket.md). */
export const MAX_RANK_COUNT = 20_000;
/** The most stocks a `summary` can cover: the server's universe (docs/api/socket.md). */
export const MAX_SUMMARY = 20_000;
/** The quote fields a `rank` can order the stocks by. */
export const RANK_FIELDS = ['price', 'change', 'changePercent', 'volume'] as const;
export type RankBy = (typeof RANK_FIELDS)[number];
export const CONNECT_TIMEOUT_MS = 10_000;
export const DEAD_AFTER_HEARTBEATS = 2.5;

export const SYMBOL_PATTERN = /^[A-Z][A-Z0-9.]{0,9}$/;

export const Quote = z.object({
  symbol: z.string().regex(SYMBOL_PATTERN),
  price: z.number().positive(),
  change: z.number(),
  changePercent: z.number(),
  ts: z.number().int(),
  // Day fields (docs/api/socket.md, "day fields"): optional, an older server sends none.
  low: z.number().positive().optional(),
  high: z.number().positive().optional(),
  volume: z.number().int().min(0).optional(),
  /** Only in a snapshot: the day at 32 prices, oldest first. The store keeps the last one. */
  spark: z.array(z.number().positive()).min(2).optional(),
});
export type Quote = z.infer<typeof Quote>;

export const HelloMessage = z.object({
  type: z.literal('hello'),
  version: z.number().int(),
  tickRate: z.number().int().min(MIN_TICK_RATE).max(MAX_TICK_RATE),
  heartbeatMs: z.number().int().positive(),
});
export type HelloMessage = z.infer<typeof HelloMessage>;

export const SnapshotMessage = z.object({
  type: z.literal('snapshot'),
  quotes: z.array(Quote),
});
export type SnapshotMessage = z.infer<typeof SnapshotMessage>;

export const QuotesMessage = z.object({
  type: z.literal('quotes'),
  seq: z.number().int().min(1),
  quotes: z.array(Quote),
});
export type QuotesMessage = z.infer<typeof QuotesMessage>;

export const HeartbeatMessage = z.object({
  type: z.literal('heartbeat'),
  ts: z.number().int(),
});
export type HeartbeatMessage = z.infer<typeof HeartbeatMessage>;

export const ErrorMessage = z.object({
  type: z.literal('error'),
  code: z.string(),
  message: z.string(),
  symbols: z.array(z.string()).optional(),
});
export type ErrorMessage = z.infer<typeof ErrorMessage>;

export const BreadthMessage = z.object({
  type: z.literal('breadth'),
  count: z.number().int().min(1).max(MAX_BREADTH),
  advancing: z.number().int().min(0),
  declining: z.number().int().min(0),
  unchanged: z.number().int().min(0),
  ts: z.number().int(),
});
export type BreadthMessage = z.infer<typeof BreadthMessage>;

/** The first `count` stocks in ascending order of `by` (ties in symbol order). */
export const RankMessage = z
  .object({
    type: z.literal('rank'),
    by: z.enum(RANK_FIELDS),
    count: z.number().int().min(1).max(MAX_RANK_COUNT),
    symbols: z.array(z.string().regex(SYMBOL_PATTERN)),
    ts: z.number().int(),
  })
  .refine((message) => message.symbols.length === message.count, {
    message: 'symbols must hold `count` entries',
    path: ['symbols'],
  });
export type RankMessage = z.infer<typeof RankMessage>;

export const SectorSummary = z.object({
  sector: z.string().min(1),
  count: z.number().int().min(1),
  advancing: z.number().int().min(0),
  declining: z.number().int().min(0),
  changePercent: z.number(),
});
export type SectorSummary = z.infer<typeof SectorSummary>;

const Mover = z.object({ symbol: z.string().regex(SYMBOL_PATTERN), changePercent: z.number() });
const Active = z.object({
  symbol: z.string().regex(SYMBOL_PATTERN),
  volume: z.number().int().min(0),
  averageVolume: z.number().int().positive(),
});
export type Mover = z.infer<typeof Mover>;
export type Active = z.infer<typeof Active>;

/** Sectors, movers and most active of the first `count` stocks (docs/api/socket.md). */
export const SummaryMessage = z.object({
  type: z.literal('summary'),
  count: z.number().int().min(1).max(MAX_SUMMARY),
  sectors: z.array(SectorSummary),
  gainers: z.array(Mover),
  losers: z.array(Mover),
  mostActive: z.array(Active),
  ts: z.number().int(),
});
export type SummaryMessage = z.infer<typeof SummaryMessage>;

export type ServerMessage =
  | HelloMessage
  | SnapshotMessage
  | QuotesMessage
  | HeartbeatMessage
  | ErrorMessage
  | BreadthMessage
  | RankMessage
  | SummaryMessage;

// Client messages the web app sends (built in code, so types only).
export type ClientMessage =
  | { type: 'subscribe'; symbols: string[] }
  | { type: 'unsubscribe'; symbols: string[] }
  | {
      type: 'config';
      /** Required in every `config`, so an older server still accepts it. */
      tickRate: number;
      paused?: boolean;
      rowsPerTick?: number;
      breadth?: number;
      rankBy?: RankBy;
      rankCount?: number;
      summary?: number;
    };

// REST: docs/api/rest.md

export const STOCKS_PATH = '/api/stocks';

export const Stock = z.object({
  symbol: z.string().regex(SYMBOL_PATTERN),
  name: z.string().min(1),
  sector: z.string().min(1),
  /** Simulated, fixed for the server run. Missing from an older server. */
  marketCap: z.number().positive().optional(),
  averageVolume: z.number().positive().optional(),
});
export type Stock = z.infer<typeof Stock>;

/** The envelope only: entries are checked one by one so a bad entry does not lose the list. */
export const StocksEnvelope = z.object({ stocks: z.array(z.unknown()) });

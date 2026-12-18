import { z } from 'zod';
import {
  BreadthMessage,
  ErrorMessage,
  HeartbeatMessage,
  HelloMessage,
  Quote,
  RankMessage,
  type ServerMessage,
  SummaryMessage,
} from './schemas.ts';

export interface DecodeStats {
  invalid: number;
  unknownType: number;
  invalidQuotes: number;
  seqGaps: number;
}

export function createDecodeStats(): DecodeStats {
  return { invalid: 0, unknownType: 0, invalidQuotes: 0, seqGaps: 0 };
}

export const decodeStats: DecodeStats = createDecodeStats();

export type DecodeLog = (reason: string, detail?: unknown) => void;

const devLog: DecodeLog = (reason, detail) => {
  if (import.meta.env?.DEV) console.warn(`[market] dropped message: ${reason}`, detail);
};

const Envelope = z.object({ type: z.string() });
const QuotesEnvelope = z.object({
  type: z.literal('quotes'),
  seq: z.number().int().min(1),
  quotes: z.array(z.unknown()),
});
const SnapshotEnvelope = z.object({
  type: z.literal('snapshot'),
  quotes: z.array(z.unknown()),
});

function validQuotes(items: unknown[], stats: DecodeStats, log: DecodeLog) {
  const quotes: Quote[] = [];
  for (const item of items) {
    const parsed = Quote.safeParse(item);
    if (parsed.success) {
      quotes.push(parsed.data);
    } else {
      stats.invalidQuotes++;
      log('invalid quote', item);
    }
  }
  return quotes;
}

/**
 * The only place server data enters the app. Returns the message, or null when it was
 * dropped (and counted). Never throws.
 */
export function decode(
  raw: unknown,
  stats: DecodeStats = decodeStats,
  log: DecodeLog = devLog,
): ServerMessage | null {
  const drop = (reason: string, detail?: unknown): null => {
    stats.invalid++;
    log(reason, detail);
    return null;
  };

  if (typeof raw !== 'string') return drop('not a text frame');
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return drop('invalid JSON', raw.slice(0, 100));
  }
  const envelope = Envelope.safeParse(json);
  if (!envelope.success) return drop('no type', json);

  switch (envelope.data.type) {
    case 'hello': {
      const r = HelloMessage.safeParse(json);
      return r.success ? r.data : drop('invalid hello', json);
    }
    case 'heartbeat': {
      const r = HeartbeatMessage.safeParse(json);
      return r.success ? r.data : drop('invalid heartbeat', json);
    }
    case 'error': {
      const r = ErrorMessage.safeParse(json);
      return r.success ? r.data : drop('invalid error', json);
    }
    case 'breadth': {
      const r = BreadthMessage.safeParse(json);
      return r.success ? r.data : drop('invalid breadth', json);
    }
    case 'rank': {
      const r = RankMessage.safeParse(json);
      return r.success ? r.data : drop('invalid rank', json);
    }
    case 'summary': {
      const r = SummaryMessage.safeParse(json);
      return r.success ? r.data : drop('invalid summary', json);
    }
    case 'snapshot': {
      const r = SnapshotEnvelope.safeParse(json);
      if (!r.success) return drop('invalid snapshot', json);
      return { type: 'snapshot', quotes: validQuotes(r.data.quotes, stats, log) };
    }
    case 'quotes': {
      const r = QuotesEnvelope.safeParse(json);
      if (!r.success) return drop('invalid quotes', json);
      return {
        type: 'quotes',
        seq: r.data.seq,
        quotes: validQuotes(r.data.quotes, stats, log),
      };
    }
    default:
      stats.unknownType++;
      log('unknown type', envelope.data.type);
      return null;
  }
}

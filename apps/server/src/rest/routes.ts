import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { history, RANGES } from '../market/history.ts';
import { type Stock, UNIVERSE_SIZE } from '../market/universe.ts';
import {
  HISTORY_RANGES,
  type HistoryRange,
  type RangeFigures,
  type RestError,
  type StockEntry,
  type StockListResponse,
  type StockSummaryResponse,
} from '../protocol/index.ts';

export interface RestOptions {
  /** The universe: the stocks every list is a prefix of. Called on the first request of each size. */
  catalog: () => readonly Pick<
    Stock,
    'symbol' | 'name' | 'sector' | 'marketCap' | 'averageVolume'
  >[];
  /** Size of the list `GET /api/stocks` answers without `count` (`STOCK_COUNT`). */
  defaultCount: number;
  /** The one origin allowed to read `/api` responses, already checked. Unset: no CORS headers. */
  corsOrigin?: string;
  /** Current prices and the clock, for the history. Unset: no history endpoint. */
  prices?: { price: (symbol: string) => number | undefined; now: () => number };
}

const JSON_TYPE = 'application/json; charset=utf-8';

/** Sizes whose body, tag and gzip are kept (the web asks for four). */
const LIST_CACHE_SIZE = 8;

/** `count` in its documented form: decimal digits, no sign, spaces or leading zeros, 1 to 20,000. */
export function parseListCount(raw: unknown): number | undefined {
  if (typeof raw !== 'string' || !/^[1-9][0-9]*$/.test(raw)) return undefined;
  const count = Number(raw);
  return count <= UNIVERSE_SIZE ? count : undefined;
}

/** Does `Accept-Encoding` name `gzip` with a weight other than 0? (`*` and `x-gzip` do not count.) */
export function acceptsGzip(header: string | undefined): boolean {
  if (header === undefined) return false;
  return header.split(',').some((entry) => {
    const [coding, ...params] = entry.split(';').map((part) => part.trim());
    if (coding?.toLowerCase() !== 'gzip') return false;
    const weight = params.map((p) => /^q\s*=\s*(.*)$/i.exec(p)?.[1]).find((w) => w !== undefined);
    return weight === undefined || Number(weight) !== 0;
  });
}

interface ListEntry {
  body: string;
  etag: string;
  gzip?: { body: Buffer; etag: string };
}

function pathOf(url: string): string {
  const end = url.search(/[?#]/);
  return end === -1 ? url : url.slice(0, end);
}

function isApiPath(url: string): boolean {
  const path = pathOf(url);
  return path === '/api' || path.startsWith('/api/');
}

/** Does an `If-None-Match` value hold the tag (weak or strong), or `*`? */
export function matchesEtag(header: string | undefined, etag: string): boolean {
  if (header === undefined) return false;
  return header.split(',').some((part) => {
    const tag = part.trim();
    return tag === '*' || tag.replace(/^W\//, '') === etag;
  });
}

/** First, lowest and highest price of a history's points. */
export function figuresOf({ points }: { points: readonly { price: number }[] }): RangeFigures {
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (const { price } of points) {
    if (price < low) low = price;
    if (price > high) high = price;
  }
  return { first: points[0]?.price ?? 0, low, high };
}

function sendError(reply: FastifyReply, status: number, error: RestError): FastifyReply {
  return reply.code(status).header('content-type', JSON_TYPE).send(JSON.stringify(error));
}

/**
 * Errors Fastify finds before it matches a route (a path that cannot be decoded). Under `/api`
 * they get the documented `bad_request` body and the CORS headers; elsewhere the default answer.
 */
export function frameworkError(
  error: Error,
  request: FastifyRequest,
  reply: FastifyReply,
  corsOrigin: string | undefined,
): FastifyReply {
  if (!isApiPath(request.url)) {
    return reply.code(400).send({ error: 'Bad Request', message: error.message, statusCode: 400 });
  }
  if (corsOrigin !== undefined) {
    reply.header('vary', 'Origin');
    if (request.headers.origin === corsOrigin) {
      reply.header('access-control-allow-origin', corsOrigin);
    }
  }
  const code = (error as { code?: unknown }).code;
  if (code === 'FST_ERR_MAX_PARAM_LENGTH') {
    // A path parameter past maxParamLength: no stock has a symbol that long.
    const match = /^\/api\/stocks\/([^/]+)(?:\/history)?$/.exec(pathOf(request.url));
    let symbol = match?.[1];
    if (symbol !== undefined) {
      try {
        symbol = decodeURIComponent(symbol);
      } catch {
        // keep the raw text
      }
      return sendError(reply, 404, {
        code: 'not_found',
        message: `No stock with the symbol ${symbol}`,
      });
    }
    return sendError(reply, 404, {
      code: 'not_found',
      message: `No endpoint for ${request.method} ${pathOf(request.url)}`,
    });
  }
  return sendError(reply, 400, {
    code: 'bad_request',
    message:
      code === 'FST_ERR_BAD_URL'
        ? `Cannot read the request: the path ${pathOf(request.url)} is not a valid URL`
        : 'Cannot read the request',
  });
}

const BODY_PROBLEMS: Record<string, string> = {
  FST_ERR_CTP_INVALID_MEDIA_TYPE: 'its media type is not supported',
  FST_ERR_CTP_EMPTY_JSON_BODY: 'it is empty',
  FST_ERR_CTP_BODY_TOO_LARGE: 'it is too large',
  FST_ERR_CTP_INVALID_CONTENT_LENGTH: 'its length does not match Content-Length',
  FST_ERR_CTP_INVALID_JSON_BODY: 'it is not valid JSON',
};

/** The documented message for a client error on a route that exists, by Fastify's error code. */
function clientErrorMessage(error: unknown): string {
  const code = (error as { code?: unknown }).code;
  if (typeof code === 'string' && code.startsWith('FST_ERR_CTP_')) {
    return `Cannot read the request body: ${BODY_PROBLEMS[code] ?? 'it could not be parsed'}`;
  }
  if (error instanceof SyntaxError) return 'Cannot read the request body: it is not valid JSON';
  return 'Cannot read the request';
}

/** REST routes under `/api` (called on the root instance, so hooks and handlers apply to all): the stock list, CORS headers and the documented errors. */
export function registerRest(app: FastifyInstance, options: RestOptions): void {
  const { corsOrigin } = options;

  app.addHook('onRequest', async (request, reply) => {
    if (corsOrigin === undefined || !isApiPath(request.url)) return;
    reply.header('vary', 'Origin');
    if (request.headers.origin === corsOrigin) {
      reply.header('access-control-allow-origin', corsOrigin);
    }
  });

  // Body, tag and gzip of the last sizes asked for, each computed once (oldest dropped first).
  const lists = new Map<number, ListEntry>();
  function listFor(count: number): ListEntry {
    const known = lists.get(count);
    if (known) {
      lists.delete(count);
      lists.set(count, known);
      return known;
    }
    const stocks: StockEntry[] = options
      .catalog()
      .slice(0, count)
      .map(({ symbol, name, sector, marketCap, averageVolume }) => ({
        symbol,
        name,
        sector,
        marketCap,
        averageVolume,
      }));
    const body = JSON.stringify({ stocks } satisfies StockListResponse);
    const etag = `"${createHash('sha256').update(body).digest('hex').slice(0, 16)}"`;
    const entry: ListEntry = { body, etag };
    lists.set(count, entry);
    if (lists.size > LIST_CACHE_SIZE) lists.delete(lists.keys().next().value as number);
    return entry;
  }

  app.get('/api/stocks', async (request: FastifyRequest, reply: FastifyReply) => {
    const raw = (request.query as Record<string, unknown>).count;
    let count = options.defaultCount;
    if (raw !== undefined) {
      const parsed = parseListCount(raw);
      if (parsed === undefined) {
        return sendError(reply, 400, {
          code: 'bad_request',
          message: `The query parameter count must be given once, as a whole number from 1 to ${UNIVERSE_SIZE.toLocaleString('en-US')} without sign or leading zeros`,
        });
      }
      count = parsed;
    }
    const entry = listFor(count);
    const gzip = acceptsGzip(request.headers['accept-encoding']);
    if (gzip && !entry.gzip) {
      entry.gzip = { body: gzipSync(entry.body), etag: `${entry.etag.slice(0, -1)}-gzip"` };
    }
    const etag = gzip && entry.gzip ? entry.gzip.etag : entry.etag;
    reply
      .header('etag', etag)
      .header('cache-control', 'no-cache')
      .header('vary', corsOrigin === undefined ? 'Accept-Encoding' : 'Origin, Accept-Encoding');
    if (matchesEtag(request.headers['if-none-match'], etag)) {
      return reply.code(304).send();
    }
    reply.code(200).header('content-type', JSON_TYPE);
    if (gzip && entry.gzip) return reply.header('content-encoding', 'gzip').send(entry.gzip.body);
    return reply.send(entry.body);
  });

  const { prices } = options;
  if (prices) {
    // The universe by symbol, built on the first one-stock request.
    let bySymbol: Map<string, StockEntry> | undefined;
    const entryOf = (symbol: string): StockEntry | undefined => {
      if (!bySymbol) {
        bySymbol = new Map(
          options
            .catalog()
            .map(({ symbol, name, sector, marketCap, averageVolume }) => [
              symbol,
              { symbol, name, sector, marketCap, averageVolume },
            ]),
        );
      }
      return bySymbol.get(symbol);
    };

    app.get('/api/stocks/:symbol', async (request, reply) => {
      const { symbol } = request.params as { symbol: string };
      const price = prices.price(symbol);
      const entry = price === undefined ? undefined : entryOf(symbol);
      if (price === undefined || entry === undefined) {
        return sendError(reply, 404, {
          code: 'not_found',
          message: `No stock with the symbol ${symbol}`,
        });
      }
      // One moment for the four ranges, so each matches the history asked for at that moment.
      const now = prices.now();
      const ranges = Object.fromEntries(
        HISTORY_RANGES.map((range) => [range, figuresOf(history(symbol, range, price, now))]),
      ) as Record<HistoryRange, RangeFigures>;
      const body: StockSummaryResponse = { ...entry, ranges };
      return reply
        .code(200)
        .header('cache-control', `public, max-age=${RANGES['1D'].maxAge}`)
        .header('content-type', JSON_TYPE)
        .send(JSON.stringify(body));
    });

    app.get('/api/stocks/:symbol/history', async (request, reply) => {
      const { symbol } = request.params as { symbol: string };
      const price = prices.price(symbol);
      if (price === undefined) {
        return sendError(reply, 404, {
          code: 'not_found',
          message: `No stock with the symbol ${symbol}`,
        });
      }
      const range = (request.query as Record<string, unknown>).range;
      if (typeof range !== 'string' || !(HISTORY_RANGES as readonly string[]).includes(range)) {
        return sendError(reply, 400, {
          code: 'bad_request',
          message: `The query parameter range must be given once, as one of ${HISTORY_RANGES.join(', ')}`,
        });
      }
      const body = history(symbol, range as HistoryRange, price, prices.now());
      return reply
        .code(200)
        .header('cache-control', `public, max-age=${RANGES[range as HistoryRange].maxAge}`)
        .header('content-type', JSON_TYPE)
        .send(JSON.stringify(body));
    });
  }

  app.setNotFoundHandler((request, reply) => {
    if (!isApiPath(request.url)) {
      return reply.code(404).send({
        message: `Route ${request.method}:${pathOf(request.url)} not found`,
        error: 'Not Found',
        statusCode: 404,
      });
    }
    return sendError(reply, 404, {
      code: 'not_found',
      message: `No endpoint for ${request.method} ${pathOf(request.url)}`,
    });
  });

  app.setErrorHandler((error, request, reply) => {
    const status =
      typeof (error as { statusCode?: unknown }).statusCode === 'number'
        ? (error as { statusCode: number }).statusCode
        : 500;
    if (!isApiPath(request.url)) {
      return reply.code(status).send({
        error: 'Error',
        message:
          status >= 500 || !(error instanceof Error) ? 'Internal Server Error' : error.message,
        statusCode: status,
      });
    }
    if (status < 500 && request.routeOptions.url === undefined) {
      // A client error (bad body, too large, wrong media type) on a path with no endpoint.
      return sendError(reply, 404, {
        code: 'not_found',
        message: `No endpoint for ${request.method} ${pathOf(request.url)}`,
      });
    }
    if (status < 500) {
      return sendError(reply, 400, { code: 'bad_request', message: clientErrorMessage(error) });
    }
    return sendError(reply, 500, {
      code: 'internal_error',
      message: 'Unexpected error while answering the request',
    });
  });
}

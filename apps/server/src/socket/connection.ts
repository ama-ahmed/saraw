import type { Simulator } from '../market/simulator.ts';
import {
  LIMITS,
  PROTOCOL_VERSION,
  parseClientFrame,
  type ServerMessage,
} from '../protocol/index.ts';

const OPEN = 1;

/** The part of a `ws` WebSocket a connection needs (so tests can pass a fake). */
export interface SocketLike {
  readonly readyState: number;
  readonly bufferedAmount: number;
  send(data: string): void;
  ping(): void;
  close(code?: number, reason?: string): void;
  terminate(): void;
}

export interface ConnectionOptions {
  simulator: Simulator;
  heartbeatMs: number;
  defaultTickRate?: number;
  now?: () => number;
  slowThresholdBytes?: number;
}

/**
 * State of one client connection: its subscriptions (symbol index to the version last sent),
 * tick rate, sequence number and timers. Nothing here outlives `dispose()`.
 */
export class Connection {
  private readonly subscriptions = new Map<number, number>();
  private tickRate: number;
  private seq = 0;
  private awaitingPong = false;
  private flushTimer: ReturnType<typeof setInterval> | undefined;
  private liveTimer: ReturnType<typeof setInterval> | undefined;
  private disposed = false;
  private readonly now: () => number;
  private readonly threshold: number;

  constructor(
    private readonly socket: SocketLike,
    private readonly options: ConnectionOptions,
  ) {
    this.tickRate = options.defaultTickRate ?? LIMITS.defaultTickRate;
    this.now = options.now ?? Date.now;
    this.threshold = options.slowThresholdBytes ?? LIMITS.slowClientBufferedBytes;
  }

  get subscriptionCount(): number {
    return this.subscriptions.size;
  }

  get currentTickRate(): number {
    return this.tickRate;
  }

  get hasTimers(): boolean {
    return this.flushTimer !== undefined || this.liveTimer !== undefined;
  }

  /** Version accepted: send `hello` first, then start the timers. */
  start(version: number = PROTOCOL_VERSION): void {
    this.send({
      type: 'hello',
      version,
      tickRate: this.tickRate,
      heartbeatMs: this.options.heartbeatMs,
    });
    this.restartFlushTimer();
    this.liveTimer = setInterval(() => this.keepAlive(), this.options.heartbeatMs);
  }

  /** Version refused: one error, then close with the documented code. */
  reject(): void {
    this.send({
      type: 'error',
      code: 'unsupported_version',
      message: `Unsupported protocol version. Supported: ${PROTOCOL_VERSION}`,
    });
    this.socket.close(LIMITS.unsupportedVersionCloseCode, 'unsupported_version');
  }

  handleFrame(data: string, isBinary: boolean): void {
    if (this.disposed) return;
    const parsed = parseClientFrame(data, isBinary);
    if (!parsed.ok) {
      this.send({ type: 'error', code: parsed.code, message: parsed.message });
      return;
    }
    const message = parsed.message;
    switch (message.type) {
      case 'subscribe':
        this.subscribe(message.symbols);
        break;
      case 'unsubscribe':
        for (const symbol of message.symbols) {
          const index = this.options.simulator.indexOf(symbol);
          if (index !== undefined) this.subscriptions.delete(index);
        }
        break;
      case 'config':
        this.tickRate = message.tickRate;
        this.restartFlushTimer();
        break;
    }
  }

  handlePong(): void {
    this.awaitingPong = false;
  }

  dispose(): void {
    this.disposed = true;
    if (this.flushTimer) clearInterval(this.flushTimer);
    if (this.liveTimer) clearInterval(this.liveTimer);
    this.flushTimer = undefined;
    this.liveTimer = undefined;
    this.subscriptions.clear();
  }

  private subscribe(symbols: string[]): void {
    const sim = this.options.simulator;
    const known = new Set<number>();
    const unknown = new Set<string>();
    for (const symbol of symbols) {
      const index = sim.indexOf(symbol);
      if (index === undefined) unknown.add(symbol);
      else known.add(index);
    }
    let added = 0;
    for (const index of known) if (!this.subscriptions.has(index)) added++;
    if (this.subscriptions.size + added > LIMITS.maxSymbolsPerConnection) {
      this.send({
        type: 'error',
        code: 'too_many_symbols',
        message: `A connection can subscribe to at most ${LIMITS.maxSymbolsPerConnection} symbols`,
      });
      return;
    }
    const quotes = [];
    for (const index of known) {
      this.subscriptions.set(index, sim.version(index));
      quotes.push(sim.quote(index));
    }
    this.send({ type: 'snapshot', quotes });
    if (unknown.size > 0) {
      const list = [...unknown];
      this.send({
        type: 'error',
        code: 'unknown_symbol',
        message: `Unknown symbol${list.length > 1 ? 's' : ''}: ${list.join(', ')}`,
        symbols: list,
      });
    }
  }

  private restartFlushTimer(): void {
    if (this.flushTimer) clearInterval(this.flushTimer);
    this.flushTimer = setInterval(() => this.flush(), 1000 / this.tickRate);
  }

  private flush(): void {
    if (this.socket.readyState !== OPEN) return;
    // Slow client: skip instead of queueing. The next flush sends the latest of everything
    // that changed since the last send, because sent versions are only updated below.
    if (this.socket.bufferedAmount > this.threshold) return;
    const sim = this.options.simulator;
    const quotes = [];
    for (const [index, sent] of this.subscriptions) {
      const version = sim.version(index);
      if (version > sent) {
        quotes.push(sim.quote(index));
        this.subscriptions.set(index, version);
      }
    }
    if (quotes.length === 0) return;
    this.seq += 1;
    this.send({ type: 'quotes', seq: this.seq, quotes });
  }

  private keepAlive(): void {
    if (this.awaitingPong) {
      this.socket.terminate();
      this.dispose();
      return;
    }
    this.awaitingPong = true;
    if (this.socket.readyState === OPEN) this.socket.ping();
    this.send({ type: 'heartbeat', ts: this.now() });
  }

  private send(message: ServerMessage): void {
    if (this.socket.readyState !== OPEN) return;
    this.socket.send(JSON.stringify(message));
  }
}

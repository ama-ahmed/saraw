import type { Simulator } from '../market/simulator.ts';
import {
  type ConfigMessage,
  LIMITS,
  PROTOCOL_VERSION,
  parseClientFrame,
  type RankBy,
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
  /** Returns a number in [0, 1): picks the symbols a batch considers. Injectable for tests. */
  random?: () => number;
}

/**
 * State of one client connection: its subscriptions (symbol index to the version last sent),
 * tick rate, pause, rows per tick, breadth size, rank settings, sequence number and timers. Nothing here outlives `dispose()`.
 */
export class Connection {
  private readonly subscriptions = new Map<number, number>();
  private tickRate: number;
  private paused = false;
  private rowsPerTick: number = LIMITS.defaultRowsPerTick;
  private breadth = 0;
  private rankBy: RankBy = 'price';
  private rankCount = 0;
  private summary = 0;
  private seq = 0;
  /** Reused by every sampled batch, so a batch allocates no array of its own. */
  private readonly scratch: number[] = [];
  private awaitingPong = false;
  private flushTimer: ReturnType<typeof setInterval> | undefined;
  private liveTimer: ReturnType<typeof setInterval> | undefined;
  private breadthTimer: ReturnType<typeof setInterval> | undefined;
  private rankTimer: ReturnType<typeof setInterval> | undefined;
  private summaryTimer: ReturnType<typeof setInterval> | undefined;
  private disposed = false;
  private readonly now: () => number;
  private readonly threshold: number;
  private readonly random: () => number;

  constructor(
    private readonly socket: SocketLike,
    private readonly options: ConnectionOptions,
  ) {
    this.tickRate = options.defaultTickRate ?? LIMITS.defaultTickRate;
    this.now = options.now ?? Date.now;
    this.threshold = options.slowThresholdBytes ?? LIMITS.slowClientBufferedBytes;
    this.random = options.random ?? Math.random;
  }

  get subscriptionCount(): number {
    return this.subscriptions.size;
  }

  get currentTickRate(): number {
    return this.tickRate;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  get currentRowsPerTick(): number {
    return this.rowsPerTick;
  }

  get currentBreadth(): number {
    return this.breadth;
  }

  get currentRankBy(): RankBy {
    return this.rankBy;
  }

  get currentRankCount(): number {
    return this.rankCount;
  }

  get currentSummary(): number {
    return this.summary;
  }

  get hasTimers(): boolean {
    return (
      this.flushTimer !== undefined ||
      this.liveTimer !== undefined ||
      this.breadthTimer !== undefined ||
      this.rankTimer !== undefined ||
      this.summaryTimer !== undefined
    );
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
        this.applyConfig(message);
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
    this.stopBreadth();
    this.stopRank();
    this.stopSummary();
    this.flushTimer = undefined;
    this.liveTimer = undefined;
    this.subscriptions.clear();
  }

  /** The message is already checked as a whole: every field is applied, the missing ones kept. */
  private applyConfig(message: ConfigMessage): void {
    const wasPaused = this.paused;
    const wasBreadth = this.breadth;
    const wasRankBy = this.rankBy;
    const wasRankCount = this.rankCount;
    const wasSummary = this.summary;
    const tickRateChanged = message.tickRate !== this.tickRate;
    this.tickRate = message.tickRate;
    this.paused = message.paused ?? this.paused;
    this.rowsPerTick = message.rowsPerTick ?? this.rowsPerTick;
    this.breadth = message.breadth ?? this.breadth;
    this.rankBy = message.rankBy ?? this.rankBy;
    this.rankCount = message.rankCount ?? this.rankCount;
    this.summary = message.summary ?? this.summary;
    // The same rate leaves the batch schedule where it is.
    if (tickRateChanged) this.restartFlushTimer();
    // A new size or a resume restarts the schedule; the same values leave it running.
    if (this.breadth === 0 || this.paused) this.stopBreadth();
    else if (this.breadth !== wasBreadth || wasPaused) this.startBreadth();
    // Rank: the same rule, restarted when the field or the size changes.
    if (this.rankCount === 0 || this.paused) this.stopRank();
    else if (this.rankBy !== wasRankBy || this.rankCount !== wasRankCount || wasPaused) {
      this.startRank();
    }
    this.syncSummary(wasSummary, wasPaused);
  }

  // Summary: the same rule as breadth, restarted when the size changes or after a resume.
  private syncSummary(wasSummary: number, wasPaused: boolean): void {
    if (this.summary === 0 || this.paused) this.stopSummary();
    else if (this.summary !== wasSummary || wasPaused) this.startSummary();
  }

  private startSummary(): void {
    this.stopSummary();
    this.sendSummary();
    this.summaryTimer = setInterval(() => this.sendSummary(), LIMITS.summaryIntervalMs);
  }

  private stopSummary(): void {
    if (this.summaryTimer) clearInterval(this.summaryTimer);
    this.summaryTimer = undefined;
  }

  private sendSummary(): void {
    if (this.paused || this.summary === 0 || this.socket.readyState !== OPEN) return;
    // Slow client: skip it, the next one carries the figures of its own moment.
    if (this.socket.bufferedAmount > this.threshold) return;
    this.send({
      type: 'summary',
      ...this.options.simulator.summary(this.summary),
      count: this.summary,
      ts: this.now(),
    });
  }

  private startRank(): void {
    this.stopRank();
    this.sendRank();
    this.rankTimer = setInterval(() => this.sendRank(), LIMITS.rankIntervalMs);
  }

  private stopRank(): void {
    if (this.rankTimer) clearInterval(this.rankTimer);
    this.rankTimer = undefined;
  }

  private sendRank(): void {
    if (this.paused || this.rankCount === 0 || this.socket.readyState !== OPEN) return;
    // Slow client: skip it, the next one carries the order of its own moment.
    if (this.socket.bufferedAmount > this.threshold) return;
    this.send({
      type: 'rank',
      by: this.rankBy,
      count: this.rankCount,
      symbols: this.options.simulator.rank(this.rankBy, this.rankCount),
      ts: this.now(),
    });
  }

  private startBreadth(): void {
    this.stopBreadth();
    this.sendBreadth();
    this.breadthTimer = setInterval(() => this.sendBreadth(), LIMITS.breadthIntervalMs);
  }

  private stopBreadth(): void {
    if (this.breadthTimer) clearInterval(this.breadthTimer);
    this.breadthTimer = undefined;
  }

  private sendBreadth(): void {
    if (this.paused || this.breadth === 0 || this.socket.readyState !== OPEN) return;
    // Slow client: skip it, the next one carries the counts of its own moment.
    if (this.socket.bufferedAmount > this.threshold) return;
    this.send({
      type: 'breadth',
      count: this.breadth,
      ...this.options.simulator.breadth(this.breadth),
      ts: this.now(),
    });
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
      quotes.push({ ...sim.quote(index), spark: sim.spark(index) });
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
    // Paused: nothing is sent and nothing is marked as sent, so the resume brings every change.
    if (this.paused) return;
    // Slow client: skip instead of queueing. The next flush sends the latest of everything
    // that changed since the last send, because sent versions are only updated below.
    if (this.socket.bufferedAmount > this.threshold) return;
    const sim = this.options.simulator;
    const quotes = [];
    for (const index of this.considered()) {
      const sent = this.subscriptions.get(index) ?? 0;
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

  /**
   * The symbols this batch looks at: all of them at rows per tick 100, otherwise
   * K = ceil(P x S / 100) of them, chosen at random without repetition (partial shuffle).
   */
  private considered(): Iterable<number> {
    // All of them: iterate the map keys, no copy.
    if (this.rowsPerTick >= LIMITS.maxRowsPerTick) return this.subscriptions.keys();
    const all = this.scratch;
    all.length = 0;
    for (const index of this.subscriptions.keys()) all.push(index);
    const take = Math.ceil((this.rowsPerTick * all.length) / 100);
    for (let i = 0; i < take; i++) {
      const j = i + Math.floor(this.random() * (all.length - i));
      const a = all[i] as number;
      all[i] = all[j] as number;
      all[j] = a;
    }
    all.length = take;
    return all;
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

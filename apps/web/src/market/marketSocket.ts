import { type DecodeStats, decode, decodeStats } from './protocol/decode.ts';
import {
  type BreadthMessage,
  type ClientMessage,
  CONNECT_TIMEOUT_MS,
  DEAD_AFTER_HEARTBEATS,
  MAX_BREADTH,
  MAX_RANK_COUNT,
  MAX_ROWS_PER_TICK,
  MAX_SUBSCRIBED_SYMBOLS,
  MAX_SUMMARY,
  MAX_TICK_RATE,
  MIN_ROWS_PER_TICK,
  MIN_TICK_RATE,
  type Quote,
  RANK_FIELDS,
  type RankBy,
  type RankMessage,
  type SummaryMessage,
  SYMBOL_PATTERN,
} from './protocol/schemas.ts';
import type { QuoteSource } from './quoteStore.ts';

export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'offline';

/** Why the state is `offline`: the browser says so, or the server refused the version. */
export type OfflineReason = 'browser-offline' | 'version-refused';

export interface SocketLike {
  readyState: number;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  onerror: ((event: Event) => void) | null;
  send(data: string): void;
  close(code?: number): void;
}

export interface NetworkStatus {
  isOnline(): boolean;
  /** Calls back on every change; returns the unsubscribe function. */
  subscribe(callback: (online: boolean) => void): () => void;
}

/** Whether the page can be seen (docs: Page Visibility API). */
export interface PageVisibility {
  isHidden(): boolean;
  /** Calls back on every change; returns the unsubscribe function. */
  subscribe(callback: (hidden: boolean) => void): () => void;
}

export interface Logger {
  warn(message: string, detail?: unknown): void;
}

export interface MarketSocketDeps {
  url: string;
  createSocket: (url: string) => SocketLike;
  /** Receives every valid quote from `snapshot` and `quotes`. */
  onQuotes: (quotes: Quote[], source: QuoteSource) => void;
  setTimeout?: (callback: () => void, ms: number) => unknown;
  clearTimeout?: (handle: unknown) => void;
  now?: () => number;
  random?: () => number;
  network?: NetworkStatus;
  /** While the page is hidden the stream is paused (default: the document's visibility). */
  visibility?: PageVisibility;
  queueMicrotask?: (callback: () => void) => void;
  stats?: DecodeStats;
  /** Rows per tick asked for until the app changes it (default 20). */
  rowsPerTick?: number;
  /** Receives the development warnings. */
  logger?: Logger;
  /** Warnings are only logged when true (defaults to Vite's development mode). */
  dev?: boolean;
}

/** What the app asks for before the user picks anything (tablecn's default). */
export const DEFAULT_ROWS_PER_TICK = 20;
/** What a new connection starts with (docs/api/socket.md, "config"). */
const SERVER_DEFAULTS = {
  paused: false,
  rowsPerTick: 100,
  breadth: 0,
  rankBy: 'price',
  rankCount: 0,
  summary: 0,
} as const;

export const browserVisibility: PageVisibility = {
  isHidden: () => typeof document !== 'undefined' && document.visibilityState === 'hidden',
  subscribe(callback) {
    if (typeof document === 'undefined') return () => {};
    const changed = () => callback(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', changed);
    return () => document.removeEventListener('visibilitychange', changed);
  },
};

const OPEN = 1;
const UNSUPPORTED_VERSION_CLOSE = 4000;
const BASE_DELAY_MS = 500;
const MAX_DELAY_MS = 15_000;

export const browserNetwork: NetworkStatus = {
  isOnline: () => navigator.onLine,
  subscribe(callback) {
    const online = () => callback(true);
    const offline = () => callback(false);
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    return () => {
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
    };
  },
};

interface Connection {
  socket: SocketLike;
  closed: boolean;
  lastSeq: number;
  connectTimer: unknown;
  watchdog: unknown;
}

/** The one price socket of the tab. Lives outside React. */
export class MarketSocket {
  private readonly deps: Required<Omit<MarketSocketDeps, 'network' | 'visibility'>> & {
    network: NetworkStatus;
    visibility: PageVisibility;
  };
  private state: ConnectionState = 'connecting';
  private offlineReason: OfflineReason | null = null;
  private stateListeners = new Set<() => void>();
  private conn: Connection | null = null;
  private retryTimer: unknown = null;
  private attempt = 0;
  private started = false;
  private finished = false; // unsupported version or disposed: never retry
  private unsubscribeNetwork: (() => void) | null = null;
  private unsubscribeVisibility: (() => void) | null = null;

  private counts = new Map<string, number>(); // consumers per valid symbol, in first-consumer order
  private touched = new Set<string>();
  // Symbols holding one of the 1,000 places. Kept across reconnects; sent in one subscribe.
  private held = new Set<string>();
  private flushQueued = false;

  private paused: boolean = SERVER_DEFAULTS.paused; // the user's pause
  private hidden = false; // the page is hidden: paused too, apart from the user's pause
  private rowsPerTick: number;
  private breadthSetting: number = SERVER_DEFAULTS.breadth;
  private latestBreadth: BreadthMessage | null = null;
  private breadthListeners = new Set<() => void>();
  private rankBy: RankBy = SERVER_DEFAULTS.rankBy;
  private rankCount: number = SERVER_DEFAULTS.rankCount;
  private latestRank: RankMessage | null = null;
  private rankListeners = new Set<() => void>();
  private summarySetting: number = SERVER_DEFAULTS.summary;
  private latestSummary: SummaryMessage | null = null;
  private summaryListeners = new Set<() => void>();
  private settingsListeners = new Set<() => void>();
  private configQueued = false;

  private requestedTickRate: number | null = null;
  private serverTickRate: number | null = null;
  private tickRateListeners = new Set<() => void>();
  private messages = 0;
  private helloReceived = false;
  private heartbeatMs = 5000;
  private lastMessageAt = 0;

  constructor(deps: MarketSocketDeps) {
    this.deps = {
      setTimeout: (cb, ms) => setTimeout(cb, ms),
      clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      now: () => performance.now(),
      random: Math.random,
      network: browserNetwork,
      visibility: browserVisibility,
      queueMicrotask: (cb) => queueMicrotask(cb),
      stats: decodeStats,
      logger: console,
      dev: import.meta.env?.DEV === true,
      rowsPerTick: DEFAULT_ROWS_PER_TICK,
      ...deps,
    };
    this.rowsPerTick = this.deps.rowsPerTick;
  }

  // --- state -------------------------------------------------------------

  getState = (): ConnectionState => this.state;

  subscribeState = (listener: () => void): (() => void) => {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  };

  /** Why the state is `offline`; null in every other state. */
  getOfflineReason = (): OfflineReason | null => this.offlineReason;

  /** Every message received on the socket, valid or not. A plain number: reading it renders nothing. */
  getMessageCount = (): number => this.messages;

  /** The tick rate in effect: the one the app set, else the latest `hello`'s, else null. */
  getTickRate = (): number | null => this.requestedTickRate ?? this.serverTickRate;

  subscribeTickRate = (listener: () => void): (() => void) => {
    this.tickRateListeners.add(listener);
    return () => {
      this.tickRateListeners.delete(listener);
    };
  };

  /** The user's pause. A hidden page pauses the stream too, without changing this. */
  getPaused = (): boolean => this.paused;

  /** Whether the server is asked to pause: the user paused, or the page is hidden. */
  private streamPaused(): boolean {
    return this.paused || this.hidden;
  }
  getRowsPerTick = (): number => this.rowsPerTick;
  getBreadthSetting = (): number => this.breadthSetting;

  getRankBy = (): RankBy => this.rankBy;
  getRankCount = (): number => this.rankCount;

  /** Calls back when pause, rows per tick, breadth or a rank setting changes. */
  subscribeSettings = (listener: () => void): (() => void) => {
    this.settingsListeners.add(listener);
    return () => {
      this.settingsListeners.delete(listener);
    };
  };

  /**
   * The latest valid `breadth` received, or null. After the size changes it can still belong to
   * the previous size until a new one arrives (the old counts are kept on purpose). Kept across
   * disconnects.
   */
  getBreadth = (): BreadthMessage | null => this.latestBreadth;

  subscribeBreadth = (listener: () => void): (() => void) => {
    this.breadthListeners.add(listener);
    return () => {
      this.breadthListeners.delete(listener);
    };
  };

  /**
   * The latest valid `rank` received for the settings in effect when it arrived, or null. After
   * `rankBy` or `rankCount` changes it can still belong to the previous settings until a new one
   * arrives (readers compare `by` and `count`). Kept across disconnects; cleared at `rankCount` 0.
   */
  getRank = (): RankMessage | null => this.latestRank;

  subscribeRank = (listener: () => void): (() => void) => {
    this.rankListeners.add(listener);
    return () => {
      this.rankListeners.delete(listener);
    };
  };

  getSummarySetting = (): number => this.summarySetting;

  /**
   * The latest valid `summary` for the size set, or null. After the size changes it can still
   * belong to the previous size until a new one arrives (readers compare `count`). Kept across
   * disconnects; cleared at size 0.
   */
  getSummary = (): SummaryMessage | null => this.latestSummary;

  subscribeSummary = (listener: () => void): (() => void) => {
    this.summaryListeners.add(listener);
    return () => {
      this.summaryListeners.delete(listener);
    };
  };

  private setState(next: ConnectionState, reason: OfflineReason | null = null): void {
    const nextReason = next === 'offline' ? reason : null;
    if (this.state === next && this.offlineReason === nextReason) return;
    this.state = next;
    this.offlineReason = nextReason;
    for (const listener of [...this.stateListeners]) listener();
  }

  private setServerTickRate(tickRate: number): void {
    const before = this.getTickRate();
    this.serverTickRate = tickRate;
    if (before !== this.getTickRate()) this.notifyTickRate();
  }

  private notifyTickRate(): void {
    for (const listener of [...this.tickRateListeners]) listener();
  }

  // --- lifecycle ---------------------------------------------------------

  start(): void {
    if (this.started || this.finished) return;
    this.started = true;
    this.hidden = this.deps.visibility.isHidden();
    this.unsubscribeVisibility = this.deps.visibility.subscribe((hidden) => this.setHidden(hidden));
    this.unsubscribeNetwork = this.deps.network.subscribe((online) => {
      if (online) this.handleOnline();
      else this.handleOffline();
    });
    if (this.deps.network.isOnline()) this.open();
    else this.setState('offline', 'browser-offline');
  }

  dispose(): void {
    this.finished = true;
    this.unsubscribeNetwork?.();
    this.unsubscribeNetwork = null;
    this.unsubscribeVisibility?.();
    this.unsubscribeVisibility = null;
    this.clearRetry();
    this.dropConnection();
    this.setState('offline');
  }

  private handleOffline(): void {
    if (this.finished) return;
    this.clearRetry();
    this.dropConnection();
    this.setState('offline', 'browser-offline');
  }

  private handleOnline(): void {
    if (this.finished || this.state !== 'offline') return;
    this.clearRetry();
    this.attempt = 0;
    this.open();
  }

  private open(): void {
    this.clearRetry();
    if (this.state === 'offline') this.setState('connecting');
    let socket: SocketLike;
    try {
      socket = this.deps.createSocket(this.deps.url);
    } catch (error) {
      this.warn('could not create the socket (check VITE_API_URL); will retry', error);
      this.scheduleRetry();
      return;
    }
    const conn: Connection = {
      socket,
      closed: false,
      lastSeq: 0,
      connectTimer: null,
      watchdog: null,
    };
    this.conn = conn;
    this.helloReceived = false;
    conn.connectTimer = this.deps.setTimeout(() => this.lost(conn), CONNECT_TIMEOUT_MS);
    socket.onmessage = (event) => {
      if (conn === this.conn) this.handleMessage(conn, event.data);
    };
    socket.onclose = (event) => {
      if (conn !== this.conn) return;
      if (event.code === UNSUPPORTED_VERSION_CLOSE) this.rejectVersion();
      else this.lost(conn);
    };
    socket.onerror = () => {
      // A close event always follows; the failure is handled there.
    };
  }

  /** Stops listening to the current socket and closes it. */
  private dropConnection(): void {
    const conn = this.conn;
    if (!conn) return;
    this.conn = null;
    conn.closed = true;
    this.deps.clearTimeout(conn.connectTimer);
    this.deps.clearTimeout(conn.watchdog);
    conn.socket.onmessage = null;
    conn.socket.onclose = null;
    conn.socket.onerror = null;
    try {
      conn.socket.close();
    } catch {
      // already closed
    }
    this.helloReceived = false;
  }

  private lost(conn: Connection): void {
    if (conn !== this.conn || this.finished) return;
    this.dropConnection();
    this.scheduleRetry();
  }

  /** Handles a failed attempt: offline, or reconnecting with the next backoff delay. */
  private scheduleRetry(): void {
    if (this.finished) return;
    if (!this.deps.network.isOnline()) {
      this.setState('offline', 'browser-offline');
      return;
    }
    this.setState('reconnecting');
    const base = Math.min(BASE_DELAY_MS * 2 ** this.attempt, MAX_DELAY_MS);
    const delay = base / 2 + this.deps.random() * (base / 2);
    this.attempt++;
    this.retryTimer = this.deps.setTimeout(() => {
      this.retryTimer = null;
      this.open();
    }, delay);
  }

  private rejectVersion(): void {
    this.finished = true;
    this.clearRetry();
    this.dropConnection();
    this.setState('offline', 'version-refused');
  }

  private clearRetry(): void {
    if (this.retryTimer !== null) {
      this.deps.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  // --- incoming ----------------------------------------------------------

  private handleMessage(conn: Connection, raw: unknown): void {
    this.messages++;
    this.lastMessageAt = this.deps.now();
    const message = decode(raw, this.deps.stats);
    if (!message) return;
    switch (message.type) {
      case 'hello':
        this.onHello(conn, message.tickRate, message.heartbeatMs);
        break;
      case 'snapshot':
        this.deps.onQuotes(message.quotes, 'snapshot');
        break;
      case 'quotes':
        if (message.seq !== conn.lastSeq + 1) this.deps.stats.seqGaps++;
        conn.lastSeq = message.seq;
        this.deps.onQuotes(message.quotes, 'quotes');
        break;
      case 'breadth':
        // One already on its way when the app changed or turned off its setting.
        if (message.count !== this.breadthSetting) break;
        this.latestBreadth = message;
        this.notifyBreadth();
        break;
      case 'summary':
        // One already on its way when the app changed or turned off its setting.
        if (message.count !== this.summarySetting) break;
        this.latestSummary = message;
        this.notifySummary();
        break;
      case 'rank':
        // One already on its way when the app changed or turned off its rank settings.
        if (message.by !== this.rankBy || message.count !== this.rankCount) break;
        this.latestRank = message;
        this.notifyRank();
        break;
      case 'error':
        if (message.code === 'unsupported_version') this.rejectVersion();
        else
          this.warn(`server error ${message.code}`, {
            symbols: message.symbols,
            message: message.message,
          });
        break;
      case 'heartbeat':
        break;
    }
  }

  private onHello(conn: Connection, defaultTickRate: number, heartbeatMs: number): void {
    this.deps.clearTimeout(conn.connectTimer);
    conn.connectTimer = null;
    this.attempt = 0;
    this.helloReceived = true;
    this.heartbeatMs = heartbeatMs;
    this.setServerTickRate(defaultTickRate);
    this.setState('live');
    this.armWatchdog(conn);
    if (
      (this.requestedTickRate !== null && this.requestedTickRate !== defaultTickRate) ||
      this.streamPaused() !== SERVER_DEFAULTS.paused ||
      this.rowsPerTick !== SERVER_DEFAULTS.rowsPerTick ||
      this.breadthSetting !== SERVER_DEFAULTS.breadth ||
      this.rankBy !== SERVER_DEFAULTS.rankBy ||
      this.rankCount !== SERVER_DEFAULTS.rankCount ||
      this.summarySetting !== SERVER_DEFAULTS.summary
    ) {
      this.sendConfig();
    }
    this.reconcile(); // places freed or wanted while disconnected
    this.touched.clear();
    if (this.held.size > 0) this.send({ type: 'subscribe', symbols: [...this.held] });
  }

  private armWatchdog(conn: Connection): void {
    const limit = this.heartbeatMs * DEAD_AFTER_HEARTBEATS;
    const check = (): void => {
      if (conn !== this.conn) return;
      const remaining = this.lastMessageAt + limit - this.deps.now();
      if (remaining <= 0) this.lost(conn);
      else conn.watchdog = this.deps.setTimeout(check, remaining);
    };
    conn.watchdog = this.deps.setTimeout(check, limit);
  }

  // --- outgoing ----------------------------------------------------------

  private send(message: ClientMessage): void {
    const conn = this.conn;
    if (conn && this.helloReceived && conn.socket.readyState === OPEN) {
      conn.socket.send(JSON.stringify(message));
    }
  }

  private warn(message: string, detail?: unknown): void {
    if (this.deps.dev) this.deps.logger.warn(`[market] ${message}`, detail);
  }

  /** Whether anything holds or waits for a subscription to `symbol`. */
  hasConsumers = (symbol: string): boolean => this.counts.has(symbol);

  /** Adds a consumer of `symbol`. Subscribes on the first one (coalesced per microtask). */
  retain(symbol: string): void {
    if (!SYMBOL_PATTERN.test(symbol)) {
      this.warn(`refused invalid symbol "${symbol}"`);
      return;
    }
    this.counts.set(symbol, (this.counts.get(symbol) ?? 0) + 1);
    this.touch(symbol);
  }

  /** Removes a consumer of `symbol`. Unsubscribes on the last one. */
  release(symbol: string): void {
    const count = this.counts.get(symbol);
    if (count === undefined) return;
    if (count <= 1) this.counts.delete(symbol);
    else this.counts.set(symbol, count - 1);
    this.touch(symbol);
  }

  private touch(symbol: string): void {
    this.touched.add(symbol);
    if (this.flushQueued) return;
    this.flushQueued = true;
    this.deps.queueMicrotask(() => {
      this.flushQueued = false;
      this.flushSubscriptions();
    });
  }

  /**
   * Brings `held` in line with the consumers: released symbols give up their place, waiting
   * symbols (in first-consumer order) take free places. Returns what changed.
   */
  private reconcile(): { remove: string[]; add: string[] } {
    const remove: string[] = [];
    for (const symbol of this.held) {
      if (!this.counts.has(symbol)) remove.push(symbol);
    }
    for (const symbol of remove) this.held.delete(symbol);
    const add: string[] = [];
    let free = MAX_SUBSCRIBED_SYMBOLS - this.held.size;
    for (const symbol of this.counts.keys()) {
      if (this.held.has(symbol)) continue;
      if (free > 0) {
        this.held.add(symbol);
        add.push(symbol);
        free--;
      } else if (this.touched.has(symbol)) {
        this.warn(`subscription limit of ${MAX_SUBSCRIBED_SYMBOLS} reached; "${symbol}" waits`);
      }
    }
    return { remove, add };
  }

  private flushSubscriptions(): void {
    if (this.touched.size === 0) return;
    const { remove, add } = this.reconcile();
    this.touched.clear();
    if (!this.helloReceived) return; // hello sends everything that is held
    // In order: the server must see the unsubscribe before the subscribe that takes its place.
    if (remove.length > 0) this.send({ type: 'unsubscribe', symbols: remove });
    if (add.length > 0) this.send({ type: 'subscribe', symbols: add });
  }

  private notifyBreadth(): void {
    for (const listener of [...this.breadthListeners]) listener();
  }

  private notifySummary(): void {
    for (const listener of [...this.summaryListeners]) listener();
  }

  private notifyRank(): void {
    for (const listener of [...this.rankListeners]) listener();
  }

  private notifySettings(): void {
    for (const listener of [...this.settingsListeners]) listener();
  }

  /** Every `config` carries all seven settings, and always the tick rate (it is required). */
  private sendConfig(): void {
    const tickRate = this.getTickRate();
    if (tickRate === null) return;
    this.send({
      type: 'config',
      tickRate,
      paused: this.streamPaused(),
      rowsPerTick: this.rowsPerTick,
      breadth: this.breadthSetting,
      rankBy: this.rankBy,
      rankCount: this.rankCount,
      summary: this.summarySetting,
    });
  }

  /** Changes made in the same task are sent as one `config`. */
  private requestConfig(): void {
    if (this.configQueued) return;
    this.configQueued = true;
    this.deps.queueMicrotask(() => {
      this.configQueued = false;
      this.sendConfig();
    });
  }

  /** Sets the tick rate (integer 1 to 60). Returns false, sending nothing, if invalid. */
  setTickRate(tickRate: number): boolean {
    if (!Number.isInteger(tickRate) || tickRate < MIN_TICK_RATE || tickRate > MAX_TICK_RATE) {
      return false;
    }
    const changed = this.getTickRate() !== tickRate;
    this.requestedTickRate = tickRate;
    if (changed) this.notifyTickRate();
    this.requestConfig();
    return true;
  }

  /** Pauses or resumes the stream of this connection. */
  setPaused(paused: boolean): boolean {
    if (typeof paused !== 'boolean') return false;
    if (paused === this.paused) return true;
    const before = this.streamPaused();
    this.paused = paused;
    this.notifySettings();
    if (this.streamPaused() !== before) this.requestConfig();
    return true;
  }

  /** The page became hidden or visible: pauses or resumes, unless the user paused. */
  private setHidden(hidden: boolean): void {
    if (this.finished || hidden === this.hidden) return;
    const before = this.streamPaused();
    this.hidden = hidden;
    if (this.streamPaused() !== before) this.requestConfig();
  }

  /** Rows per tick, an integer percentage from 1 to 100. */
  setRowsPerTick(rowsPerTick: number): boolean {
    if (
      !Number.isInteger(rowsPerTick) ||
      rowsPerTick < MIN_ROWS_PER_TICK ||
      rowsPerTick > MAX_ROWS_PER_TICK
    ) {
      return false;
    }
    if (rowsPerTick === this.rowsPerTick) return true;
    this.rowsPerTick = rowsPerTick;
    this.notifySettings();
    this.requestConfig();
    return true;
  }

  /** How many stocks `breadth` counts, 0 to 20,000; 0 turns it off and clears the last one. */
  setBreadth(breadth: number): boolean {
    if (!Number.isInteger(breadth) || breadth < 0 || breadth > MAX_BREADTH) return false;
    if (breadth === this.breadthSetting) return true;
    this.breadthSetting = breadth;
    this.notifySettings();
    if (breadth === 0 && this.latestBreadth) {
      this.latestBreadth = null;
      this.notifyBreadth();
    }
    this.requestConfig();
    return true;
  }

  /** The quote field `rank` orders the stocks by: `price`, `change` or `changePercent`. */
  setRankBy(rankBy: RankBy): boolean {
    if (!(RANK_FIELDS as readonly unknown[]).includes(rankBy)) return false;
    if (rankBy === this.rankBy) return true;
    this.rankBy = rankBy;
    this.notifySettings();
    // A rank by the old field no longer applies: dropping it keeps an old order from coming back.
    if (this.latestRank) {
      this.latestRank = null;
      this.notifyRank();
    }
    this.requestConfig();
    return true;
  }

  /** How many stocks `rank` orders, 0 to 20,000; 0 turns it off and clears the last one. */
  setRankCount(rankCount: number): boolean {
    if (!Number.isInteger(rankCount) || rankCount < 0 || rankCount > MAX_RANK_COUNT) return false;
    if (rankCount === this.rankCount) return true;
    this.rankCount = rankCount;
    this.notifySettings();
    if (rankCount === 0 && this.latestRank) {
      this.latestRank = null;
      this.notifyRank();
    }
    this.requestConfig();
    return true;
  }

  /** How many stocks `summary` covers, 0 to 20,000; 0 turns it off and clears the last one. */
  setSummary(summary: number): boolean {
    if (!Number.isInteger(summary) || summary < 0 || summary > MAX_SUMMARY) return false;
    if (summary === this.summarySetting) return true;
    this.summarySetting = summary;
    this.notifySettings();
    if (summary === 0 && this.latestSummary) {
      this.latestSummary = null;
      this.notifySummary();
    }
    this.requestConfig();
    return true;
  }
}

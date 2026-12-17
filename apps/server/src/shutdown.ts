export const SHUTDOWN_TIMEOUT_MS = 5_000;

export interface ShutdownOptions {
  /** Stops the app: closes sockets and the simulator. */
  close: () => Promise<void>;
  exit: (code: number) => void;
  log: (line: string) => void;
  timeoutMs?: number;
}

/**
 * One shutdown for the first signal: log a line, close, exit 0. A later signal is ignored.
 * If closing takes longer than the timeout, or fails, the process exits 1.
 */
export function createShutdown(options: ShutdownOptions): (signal: string) => void {
  let started = false;
  return (signal) => {
    if (started) return;
    started = true;
    options.log(`${signal} received, shutting down`);
    const timer = setTimeout(() => {
      options.log(`shutdown took more than ${(options.timeoutMs ?? SHUTDOWN_TIMEOUT_MS) / 1000} s`);
      options.exit(1);
    }, options.timeoutMs ?? SHUTDOWN_TIMEOUT_MS);
    timer.unref();
    options.close().then(
      () => {
        clearTimeout(timer);
        options.exit(0);
      },
      (error: unknown) => {
        clearTimeout(timer);
        options.log(`shutdown failed: ${error instanceof Error ? error.message : String(error)}`);
        options.exit(1);
      },
    );
  };
}

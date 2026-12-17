import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeAllSockets, SHUTDOWN_GRACE_MS } from './route.ts';

function fake() {
  const client = { close: vi.fn(), terminate: vi.fn() };
  let onClose: () => void = () => {};
  const server = {
    clients: new Set([client]),
    close: (cb: () => void) => {
      onClose = cb;
    },
  };
  return { client, server, finish: () => onClose() };
}

afterEach(() => vi.useRealTimers());

describe('closeAllSockets', () => {
  it('closes with 1001 at once and terminates what is still open after the grace', () => {
    vi.useFakeTimers();
    const { client, server } = fake();
    closeAllSockets(server, () => {});
    expect(client.close).toHaveBeenCalledWith(1001, 'server shutting down');
    vi.advanceTimersByTime(SHUTDOWN_GRACE_MS - 1);
    expect(client.terminate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(client.terminate).toHaveBeenCalledTimes(1);
  });

  it('does not terminate when the server closed within the grace', () => {
    vi.useFakeTimers();
    const { client, server, finish } = fake();
    const done = vi.fn();
    closeAllSockets(server, done);
    finish();
    expect(done).toHaveBeenCalled();
    vi.advanceTimersByTime(SHUTDOWN_GRACE_MS * 2);
    expect(client.terminate).not.toHaveBeenCalled();
  });
});

import websocket from '@fastify/websocket';
import type { FastifyInstance } from 'fastify';
import type { RawData } from 'ws';
import type { Simulator } from '../market/simulator.ts';
import { LIMITS, SUPPORTED_VERSIONS } from '../protocol/index.ts';
import { Connection } from './connection.ts';

export interface SocketRouteOptions {
  simulator: Simulator;
  heartbeatMs?: number;
}

const SHUTDOWN_CLOSE_CODE = 1001;
const SHUTDOWN_REASON = 'server shutting down';

/** Only the exact text of a supported version counts: `01`, `1.0`, `+1` and empty do not. */
function requestedVersion(url: string): number | undefined {
  const v = new URL(url, 'http://localhost').searchParams.get('v');
  return SUPPORTED_VERSIONS.find((supported) => String(supported) === v);
}

function frameText(data: RawData): string {
  if (typeof data === 'string') return data;
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  return Buffer.from(data as ArrayBuffer).toString('utf8');
}

/** Registers `GET /ws?v=1`. */
export async function registerPriceSocket(
  app: FastifyInstance,
  options: SocketRouteOptions,
): Promise<void> {
  await app.register(websocket, {
    options: { maxPayload: LIMITS.maxClientMessageBytes },
    // On shutdown every client gets close code 1001, so the browser can tell a restart apart.
    preClose(done) {
      const server = this.websocketServer;
      for (const client of server.clients) client.close(SHUTDOWN_CLOSE_CODE, SHUTDOWN_REASON);
      server.close(() => done());
    },
  });
  app.get('/ws', { websocket: true }, (socket, request) => {
    const connection = new Connection(socket, {
      simulator: options.simulator,
      heartbeatMs: options.heartbeatMs ?? LIMITS.heartbeatMs,
    });
    const version = requestedVersion(request.url);
    socket.on('close', () => connection.dispose());
    socket.on('error', () => connection.dispose());
    if (version === undefined) {
      connection.reject();
      return;
    }
    socket.on('message', (data: RawData, isBinary: boolean) =>
      connection.handleFrame(isBinary ? '' : frameText(data), isBinary),
    );
    socket.on('pong', () => connection.handlePong());
    connection.start(version);
  });
}

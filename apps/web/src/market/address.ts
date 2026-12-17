import { PROTOCOL_VERSION, SOCKET_PATH } from './protocol/schemas.ts';

/** Builds the socket address: VITE_API_URL, or the page origin, with the documented path. */
export function socketUrl(apiUrl: string | undefined, pageOrigin: string): string {
  const base = (apiUrl?.trim() || pageOrigin).replace(/\/+$/, '');
  return `${base.replace(/^http/i, 'ws')}${SOCKET_PATH}?v=${PROTOCOL_VERSION}`;
}

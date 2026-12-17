import { PROTOCOL_VERSION, SOCKET_PATH } from './protocol/schemas.ts';

/** The server's base address: VITE_API_URL, or the page origin, without a trailing slash. */
export function baseUrl(apiUrl: string | undefined, pageOrigin: string): string {
  return (apiUrl?.trim() || pageOrigin).replace(/\/+$/, '');
}

/** Builds the socket address: VITE_API_URL, or the page origin, with the documented path. */
export function socketUrl(apiUrl: string | undefined, pageOrigin: string): string {
  return `${baseUrl(apiUrl, pageOrigin).replace(/^http/i, 'ws')}${SOCKET_PATH}?v=${PROTOCOL_VERSION}`;
}

/** Builds a REST address from a path such as `/api/stocks`. */
export function apiUrl(
  path: string,
  configured: string | undefined = import.meta.env.VITE_API_URL,
  pageOrigin: string = window.location.origin,
): string {
  return `${baseUrl(configured, pageOrigin)}${path}`;
}

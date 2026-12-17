// A static host for the built web app, the way a CDN or object store serves it: a file by its
// path, `index.html` for every other path (so deep links work), no proxy for `/api` or `/ws`.
// Usage: node static-server.mjs <directory> <port> [host]

import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

const [directory, portText, host = '127.0.0.1'] = process.argv.slice(2);
if (!directory || !portText) {
  console.error('Usage: node static-server.mjs <directory> <port> [host]');
  process.exit(1);
}
const root = resolve(directory);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

async function fileFor(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return undefined; // a malformed percent-encoding is a path no file has: answer index.html
  }
  const path = normalize(join(root, decoded));
  if (path !== root && !path.startsWith(root + sep)) return undefined;
  try {
    return (await stat(path)).isFile() ? path : undefined;
  } catch {
    return undefined;
  }
}

createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? '/', 'http://localhost');
  const file = (await fileFor(pathname)) ?? join(root, 'index.html');
  try {
    const body = await readFile(file);
    response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch {
    response.writeHead(404, { 'content-type': 'text/plain' });
    response.end('Not found');
  }
}).listen(Number(portText), host, () => {
  console.log(`serving ${root} on http://${host}:${portText}`);
});

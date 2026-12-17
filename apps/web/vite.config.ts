import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export const DEFAULT_API_PROXY_TARGET = 'http://127.0.0.1:8080';

/** Where the dev and preview servers forward `/api` and `/ws`. Unset or empty gives the default. */
export function proxyTarget(value: string | undefined): string {
  return value && value.trim() !== '' ? value : DEFAULT_API_PROXY_TARGET;
}

const target = proxyTarget(process.env.API_PROXY_TARGET);
const proxy = {
  '/api': target,
  '/ws': { target, ws: true },
};

const pkg = JSON.parse(
  readFileSync(fileURLToPath(new URL('./package.json', import.meta.url)), 'utf8'),
) as { version: string };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  server: { port: 5173, proxy },
  preview: { proxy },
});

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export const DEFAULT_API_PROXY_TARGET = 'http://127.0.0.1:8080';

/** Where the dev and preview servers forward `/api` and `/ws`. Unset or empty gives the default. */
export function proxyTarget(value: string | undefined): string {
  return value && value.trim() !== '' ? value : DEFAULT_API_PROXY_TARGET;
}

/**
 * Vite's cache folder, which also holds its process lock. Unset or empty gives Vite's default.
 * A second dev server (for example Playwright's) sets its own to run next to the first.
 */
export function devCacheDir(value: string | undefined): string | undefined {
  return value && value.trim() !== '' ? value : undefined;
}

/**
 * The server's address as the build receives it. Empty or unset passes (the page's own origin is
 * used). Otherwise it must be an absolute http or https address, optionally with a path, without
 * a query or fragment. Returns the value, or throws a message naming the setting and the form.
 */
export function checkApiUrl(value: string | undefined): string | undefined {
  if (value === undefined || value.trim() === '') return value;
  const fail = (): never => {
    throw new Error(
      `Invalid VITE_API_URL "${value}": it must be an http or https address such as https://api.example.com`,
    );
  };
  const text = value.trim();
  if (text.includes('?') || text.includes('#')) return fail();
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return fail();
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.hostname === '') return fail();
  return value;
}

const target = proxyTarget(process.env.API_PROXY_TARGET);
const proxy = {
  '/api': target,
  '/ws': { target, ws: true },
};

const pkg = JSON.parse(
  readFileSync(fileURLToPath(new URL('./package.json', import.meta.url)), 'utf8'),
) as { version: string };

export default defineConfig(({ command, mode }) => {
  if (command === 'build') {
    checkApiUrl(loadEnv(mode, process.cwd(), 'VITE_').VITE_API_URL);
  }
  return config;
});

const config = {
  cacheDir: devCacheDir(process.env.DEV_CACHE_DIR),
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: { manifest: true },
  server: { port: 5173, proxy },
  preview: { proxy },
};

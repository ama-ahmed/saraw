import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { expect, test } from '@playwright/test';

// Design decision 14: what the browser must download before the first screen can render is the
// entry script and every script it preloads. Chunks loaded later (the chart) are not counted.
// The preview server (port 5181) builds `apps/web` before it starts, so `dist` is current.

const LIMIT_BYTES = 200_000;
const DIST = new URL('../../apps/web/dist/', import.meta.url);

test('@perf first download is at most 200 KB gzipped', () => {
  const html = readFileSync(new URL('index.html', DIST), 'utf8');

  const entries = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g)].map((m) => m[1]);
  const preloads = [...html.matchAll(/<link\b[^>]*>/g)]
    .map((m) => m[0])
    .filter((tag) => /\brel="modulepreload"/.test(tag))
    .map((tag) => /\bhref="([^"]+)"/.exec(tag)?.[1]);
  const files = [...new Set([...entries, ...preloads])].filter((f): f is string => !!f);

  expect(entries.length, 'index.html has an entry script').toBeGreaterThan(0);

  const sizes = files.map((file) => {
    const path = file.replace(/^\//, '');
    const gzipped = gzipSync(readFileSync(new URL(path, DIST)), { level: 9 }).length;
    return { file, gzipped };
  });
  const total = sizes.reduce((sum, s) => sum + s.gzipped, 0);

  const report =
    `first download: ${sizes.map((s) => `${s.file} ${s.gzipped} B`).join(', ')}; ` +
    `total ${total} B gzipped (limit ${LIMIT_BYTES} B)`;
  console.log(report);
  test.info().annotations.push({ type: 'size', description: report });

  expect(total).toBeLessThanOrEqual(LIMIT_BYTES);
});

import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import {
  CHART_SOURCE,
  chartFiles,
  DIST,
  firstDownloadFiles,
  gzippedSize,
  manifest,
} from './dist.ts';

// Design decision 14: what the browser must download before the first screen can render is the
// entry script and every script it preloads. Chunks loaded later (the chart) are not counted.
// The preview server (port 5181) builds `apps/web` before it starts, so `dist` is current.

const LIMIT_BYTES = 200_000;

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

// The chart (design decision 5) is its own file, found through the Vite manifest: it must not
// be part of the first download, and both sizes are printed.
test('@perf the chart chunk is not in the first download, and both sizes are printed', () => {
  const { chunk, own } = chartFiles();
  const first = firstDownloadFiles().map((f) => f.replace(/^\//, ''));
  const entry = manifest()['index.html'];

  expect(first, 'the chart chunk is not preloaded or loaded by index.html').not.toContain(chunk);
  for (const file of own) expect(first).not.toContain(file);
  expect(entry?.imports ?? [], 'the entry does not import the chart statically').not.toContain(
    CHART_SOURCE,
  );
  expect(entry?.dynamicImports ?? []).toContain(CHART_SOURCE);

  const firstBytes = first.reduce((sum, file) => sum + gzippedSize(file), 0);
  const chartBytes = own.reduce((sum, file) => sum + gzippedSize(file), 0);
  const report = `first download ${firstBytes} B gzipped; chart ${chunk} ${chartBytes} B gzipped`;
  console.log(report);
  test.info().annotations.push({ type: 'size', description: report });
  expect(chartBytes).toBeGreaterThan(0);
});

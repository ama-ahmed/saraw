import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

// What the production build wrote to `apps/web/dist`: the files of the first download, and the
// files of the chart, found through the Vite manifest (`build.manifest: true`).

export const DIST = new URL('../../apps/web/dist/', import.meta.url);
export const CHART_SOURCE = 'src/detail/chart/PriceChart.tsx';

interface ManifestEntry {
  file: string;
  isEntry?: boolean;
  isDynamicEntry?: boolean;
  imports?: string[];
  dynamicImports?: string[];
}

export const gzippedSize = (file: string) =>
  gzipSync(readFileSync(new URL(file.replace(/^\//, ''), DIST)), { level: 9 }).length;

/** The entry script and every script `index.html` preloads, as paths from the site root. */
export function firstDownloadFiles(): string[] {
  const html = readFileSync(new URL('index.html', DIST), 'utf8');
  const entries = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g)].map((m) => m[1]);
  const preloads = [...html.matchAll(/<link\b[^>]*>/g)]
    .map((m) => m[0])
    .filter((tag) => /\brel="modulepreload"/.test(tag))
    .map((tag) => /\bhref="([^"]+)"/.exec(tag)?.[1]);
  return [...new Set([...entries, ...preloads])].filter((f): f is string => !!f);
}

export function manifest(): Record<string, ManifestEntry> {
  return JSON.parse(readFileSync(new URL('.vite/manifest.json', DIST), 'utf8'));
}

/** The chart's own file, and the files it imports that the first download does not hold. */
export function chartFiles(): { chunk: string; own: string[] } {
  const entries = manifest();
  const chart = entries[CHART_SOURCE];
  if (!chart) throw new Error(`${CHART_SOURCE} is not in the Vite manifest`);
  const first = new Set(firstDownloadFiles().map((f) => f.replace(/^\//, '')));
  const own = new Set<string>([chart.file]);
  const walk = (keys: string[] = []) => {
    for (const key of keys) {
      const entry = entries[key];
      if (!entry || first.has(entry.file) || own.has(entry.file)) continue;
      own.add(entry.file);
      walk(entry.imports);
    }
  };
  walk(chart.imports);
  return { chunk: chart.file, own: [...own] };
}

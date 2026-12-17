import type { CSSProperties } from 'react';

const KNOWN = new Set([
  'technology',
  'communication-services',
  'consumer-discretionary',
  'consumer-staples',
  'financials',
  'health-care',
  'industrials',
  'energy',
  'utilities',
  'real-estate',
  'materials',
]);

export function sectorSlug(sector: string): string {
  const slug = sector
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return KNOWN.has(slug) ? slug : 'other';
}

const styles = new Map<string, CSSProperties>();

/** The tint and letter color of a sector's avatar (docs/design.md), one object per sector. */
export function sectorStyle(sector: string): CSSProperties {
  const slug = sectorSlug(sector);
  let style = styles.get(slug);
  if (!style) {
    style = { backgroundColor: `var(--sector-${slug}-tint)`, color: `var(--sector-${slug}-ink)` };
    styles.set(slug, style);
  }
  return style;
}

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createDecodeStats, decode } from './decode.ts';

// The checks of decode.test.ts must fail when an example and the code disagree. Here a copy
// of each server example is changed in memory (docs/api is never touched) and decode must
// no longer return it unchanged.
const dir = new URL('../../../../../docs/api/examples/socket/server/', import.meta.url);
type Json = Record<string, unknown>;
const load = (name: string) =>
  JSON.parse(readFileSync(new URL(`${name}.json`, dir), 'utf8')) as Json;
const run = (value: unknown) => {
  const stats = createDecodeStats();
  return { result: decode(JSON.stringify(value), stats, () => {}), stats };
};

function renameField(target: Json, from: string): Json {
  const copy = { ...target, [`${from}_renamed`]: target[from] };
  delete copy[from];
  return copy;
}

describe('example checks fail when an example and the code disagree', () => {
  for (const name of ['hello', 'heartbeat', 'error', 'breadth', 'rank']) {
    it(`${name}: a renamed or retyped field is rejected`, () => {
      const original = load(name);
      expect(run(original).result).toEqual(original); // baseline: unchanged copy passes
      const field = name === 'error' ? 'code' : Object.keys(original).find((k) => k !== 'type');
      const key = field as string;

      const renamed = run(renameField(original, key));
      expect(renamed.result).toBeNull();
      expect(renamed.stats.invalid).toBe(1);

      const retyped = run({ ...original, [key]: typeof original[key] === 'number' ? 'x' : 7 });
      expect(retyped.result).toBeNull();
      expect(retyped.stats.invalid).toBe(1);
    });
  }

  for (const name of ['snapshot', 'quotes']) {
    it(`${name}: a renamed or retyped field in a quote drops that quote, so the result differs`, () => {
      const original = load(name) as { quotes: Json[] } & Json;
      expect(run(original).result).toEqual(original);

      const renamed = structuredClone(original);
      renamed.quotes[0] = renameField(renamed.quotes[0] as Json, 'changePercent');
      const a = run(renamed);
      expect(a.result).not.toEqual(renamed);
      expect(a.stats.invalidQuotes).toBe(1);

      const retyped = structuredClone(original);
      (retyped.quotes[0] as Json).price = String((retyped.quotes[0] as Json).price);
      const b = run(retyped);
      expect(b.result).not.toEqual(retyped);
      expect(b.stats.invalidQuotes).toBe(1);
    });
  }

  it('quotes: a renamed envelope field is rejected', () => {
    const renamed = renameField(load('quotes'), 'seq');
    expect(run(renamed).result).toBeNull();
  });
});

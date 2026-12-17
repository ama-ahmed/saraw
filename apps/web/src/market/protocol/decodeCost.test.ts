import { describe, expect, it } from 'vitest';
import { createDecodeStats, decode } from './decode.ts';

const QUOTES = 1000;
const RUNS = 200;
const LIMIT_MS = 2;

function message(): string {
  const quotes = Array.from({ length: QUOTES }, (_, i) => ({
    symbol: `S${i.toString(36).toUpperCase()}`,
    price: 100 + i / 100,
    change: (i % 7) - 3.15,
    changePercent: ((i % 7) - 3.15) / 10,
    ts: 1797517804233 + i,
  }));
  return JSON.stringify({ type: 'quotes', seq: 1, quotes });
}

// Design decision 15: what the web app spends parsing and checking one big `quotes` message.
describe('decode cost', () => {
  it(`decodes a ${QUOTES}-quote message in under ${LIMIT_MS} ms (median of ${RUNS} runs)`, () => {
    const raw = message();
    const stats = createDecodeStats();
    const log = () => {};
    // Warm up, so the JIT is not counted.
    for (let i = 0; i < 20; i++) decode(raw, stats, log);

    const times: number[] = [];
    let last: ReturnType<typeof decode> = null;
    for (let i = 0; i < RUNS; i++) {
      const start = performance.now();
      last = decode(raw, stats, log);
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    const median = times[Math.floor(RUNS / 2)] as number;
    console.log(
      `decode of a ${QUOTES}-quote message: median ${median.toFixed(3)} ms, max ${(times.at(-1) as number).toFixed(3)} ms over ${RUNS} runs`,
    );

    // Every quote really went through the check, so a decoder that skipped work cannot pass.
    expect(last).toMatchObject({ type: 'quotes' });
    expect((last as { quotes: unknown[] }).quotes).toHaveLength(QUOTES);
    expect(stats.invalidQuotes).toBe(0);
    expect(median).toBeLessThan(LIMIT_MS);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_STEP, Simulator } from './simulator.ts';
import { buildUniverse, type Stock } from './universe.ts';

function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const decimals = (n: number) => Math.abs(Math.round(n * 100) / 100 - n) < 1e-9;

afterEach(() => vi.useRealTimers());

describe('price steps', () => {
  it('stay within 0.1 % on the unrounded price', () => {
    expect(MAX_STEP).toBe(0.001);
    const sim = new Simulator(buildUniverse(), { random: seeded(5), moveShare: 1 });
    const before = Array.from({ length: sim.count }, (_, i) => sim.exactPrice(i));
    let worst = 0;
    for (let n = 0; n < 2000; n++) {
      sim.step();
      for (let i = 0; i < sim.count; i++) {
        const price = sim.exactPrice(i);
        const prev = before[i] ?? price;
        if (prev > 0.02) worst = Math.max(worst, Math.abs(price - prev) / prev);
        before[i] = price;
      }
    }
    expect(worst).toBeGreaterThan(0.0004);
    expect(worst).toBeLessThanOrEqual(0.001 + 1e-12);
  });

  it('send at most two decimals on price, change and percent', () => {
    const sim = new Simulator(buildUniverse(), { random: seeded(1), moveShare: 0.5 });
    const before = Array.from({ length: sim.count }, (_, i) => sim.exactPrice(i));
    let worst = 0;
    let badDecimals = 0;
    for (let n = 0; n < 10_000; n++) {
      sim.step();
      for (let i = 0; i < sim.count; i++) {
        const price = sim.exactPrice(i);
        const prev = before[i] ?? price;
        if (prev >= 1) worst = Math.max(worst, Math.abs(price - prev) / prev);
        before[i] = price;
      }
      if (n % 500 === 0) {
        for (let i = 0; i < sim.count; i++) {
          const q = sim.quote(i);
          if (!(decimals(q.price) && decimals(q.change) && decimals(q.changePercent)))
            badDecimals++;
        }
      }
    }
    expect(worst).toBeGreaterThan(0);
    expect(worst).toBeLessThanOrEqual(0.001 + 1e-12);
    expect(badDecimals).toBe(0);
  });

  it('moves prices without any client', () => {
    vi.useFakeTimers();
    const sim = new Simulator(buildUniverse(), { random: seeded(2) });
    const before = Array.from({ length: sim.count }, (_, i) => sim.version(i));
    sim.start();
    vi.advanceTimersByTime(1000);
    sim.stop();
    expect(before.some((v, i) => sim.version(i) > v)).toBe(true);
  });

  it('stops its timer on stop', () => {
    vi.useFakeTimers();
    const sim = new Simulator(buildUniverse(5));
    sim.start();
    sim.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('raises the version only when the sent price changes and keeps ts monotonic', () => {
    let t = 1000;
    const sim = new Simulator(buildUniverse(3), { random: seeded(3), now: () => t, moveShare: 1 });
    for (let n = 0; n < 200; n++) {
      const prev = Array.from({ length: 3 }, (_, i) => ({ v: sim.version(i), q: sim.quote(i) }));
      t -= n % 2 === 0 ? 0 : 5; // a clock that sometimes goes back
      sim.step();
      prev.forEach((p, i) => {
        const q = sim.quote(i);
        expect(sim.version(i) > p.v).toBe(q.price !== p.q.price);
        expect(q.ts).toBeGreaterThanOrEqual(p.q.ts);
      });
    }
  });

  it('measures the step time at 5,000 symbols', () => {
    const sim = new Simulator(buildUniverse(5000), { random: seeded(4) });
    for (let n = 0; n < 50; n++) sim.step();
    const start = performance.now();
    for (let n = 0; n < 600; n++) sim.step();
    const perStep = (performance.now() - start) / 600;
    console.log(`simulator step at 5,000 symbols: ${perStep.toFixed(4)} ms`);
    expect(perStep).toBeLessThan(5);
  });
});

describe('step bound over 10,000 steps', () => {
  it('never moves an unrounded price of $1.00 or more by more than 0.1 %', () => {
    const sim = new Simulator(buildUniverse(), { random: seeded(11), moveShare: 0.5 });
    const before = Array.from({ length: sim.count }, (_, i) => sim.exactPrice(i));
    let worst = 0;
    let checked = 0;
    for (let n = 0; n < 10_000; n++) {
      sim.step();
      for (let i = 0; i < sim.count; i++) {
        const price = sim.exactPrice(i);
        const prev = before[i] ?? price;
        if (prev >= 1) {
          worst = Math.max(worst, Math.abs(price - prev) / prev);
          checked++;
        }
        before[i] = price;
      }
    }
    expect(checked).toBeGreaterThan(0);
    expect(worst).toBeGreaterThan(0);
    expect(worst).toBeLessThanOrEqual(0.001 + 1e-12);
  });
});

describe('one minute', () => {
  it('stays close to the start (seeded, default universe, 3,600 steps)', () => {
    const sim = new Simulator(buildUniverse(), { random: seeded(7) });
    const start = Array.from({ length: sim.count }, (_, i) => sim.exactPrice(i));
    for (let n = 0; n < 3600; n++) sim.step();
    const moves = start.map((p, i) => Math.abs(sim.exactPrice(i) - p) / p).sort((a, b) => a - b);
    const median = moves[Math.floor(moves.length / 2)] ?? 0;
    const largest = moves[moves.length - 1] ?? 0;
    console.log(
      `one minute: median ${(median * 100).toFixed(3)} %, largest ${(largest * 100).toFixed(3)} %`,
    );
    expect(largest).toBeLessThanOrEqual(0.03);
  });
});

describe('price floor', () => {
  it('never goes below $0.01 under constant downward pressure', () => {
    const stock: Stock = { symbol: 'LOW', name: 'Low', sector: 'X', referencePrice: 0.02 };
    const sim = new Simulator([stock], { random: () => 0, moveShare: 1 });
    for (let n = 0; n < 3000; n++) {
      sim.step();
      expect(sim.exactPrice(0)).toBeGreaterThanOrEqual(0.01);
      expect(sim.quote(0).price).toBeGreaterThanOrEqual(0.01);
    }
    expect(sim.quote(0).price).toBe(0.01);
  });
});

describe('change against the reference price', () => {
  function simAt(ref: number, price: number): Simulator {
    const stock: Stock = { symbol: 'REF', name: 'Ref', sector: 'X', referencePrice: ref };
    const sim = new Simulator([stock], { moveShare: 1 });
    // Walk the private state through the public step with a rigged random source.
    (sim as unknown as { raw: Float64Array }).raw[0] = price;
    (sim as unknown as { cents: Float64Array }).cents[0] = Math.round(price * 100);
    return sim;
  }
  it('reports change and percent', () => {
    expect(simAt(200, 203).quote(0)).toMatchObject({ price: 203, change: 3, changePercent: 1.5 });
    expect(simAt(200, 197).quote(0)).toMatchObject({ price: 197, change: -3, changePercent: -1.5 });
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { history } from './history.ts';
import { MAX_STEP, mulberry32, Simulator } from './simulator.ts';
import { buildUniverse, type Stock, UNIVERSE_SIZE } from './universe.ts';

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

describe('mulberry32', () => {
  const draw = (random: () => number, n: number) => Array.from({ length: n }, random);

  it('returns values in [0, 1)', () => {
    for (const v of draw(mulberry32(42), 10_000)) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('gives the same sequence for the same seed', () => {
    expect(draw(mulberry32(7), 100)).toEqual(draw(mulberry32(7), 100));
  });

  it('gives a different sequence for another seed', () => {
    expect(draw(mulberry32(7), 100)).not.toEqual(draw(mulberry32(8), 100));
  });
});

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
    // Every stock moves each step with a push of 0.05 % / sqrt(10), about 0.0158 %.
    expect(worst).toBeGreaterThan(0.00012);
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

  it('measures the step time at 20,000 symbols', () => {
    const sim = new Simulator(buildUniverse(UNIVERSE_SIZE), { random: seeded(4) });
    for (let n = 0; n < 50; n++) sim.step();
    const start = performance.now();
    for (let n = 0; n < 600; n++) sim.step();
    const perStep = (performance.now() - start) / 600;
    console.log(`simulator step at 20,000 symbols: ${perStep.toFixed(4)} ms`);
    // 60 steps a second: 10 % of a core is 1.67 ms a step. The built server's CPU is measured in
    // simulation-cost.test.ts; this bound is loose so that a busy machine does not fail it.
    expect(perStep).toBeLessThan(4);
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
    const stock: Stock = {
      symbol: 'LOW',
      name: 'Low',
      sector: 'X',
      referencePrice: 0.02,
      marketCap: 1,
      averageVolume: 1,
    };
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
    const stock: Stock = {
      symbol: 'REF',
      name: 'Ref',
      sector: 'X',
      referencePrice: ref,
      marketCap: 1,
      averageVolume: 1,
    };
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

describe('every stock moves at every step', () => {
  it('gives at least 40 % of the real stocks a new price in cents in one seeded step', () => {
    const sim = new Simulator(buildUniverse(), { random: seeded(21) });
    for (let n = 0; n < 100; n++) sim.step(); // away from the reference prices
    const before = Array.from({ length: sim.count }, (_, i) => sim.version(i));
    sim.step();
    const changed = before.filter((v, i) => sim.version(i) > v).length;
    console.log(`changed cents in one step: ${changed} of ${sim.count}`);
    expect(changed / sim.count).toBeGreaterThanOrEqual(0.4);
  });

  it('keeps the volatility per second: 0.05 % to 0.10 % over 10 simulated minutes', () => {
    const sim = new Simulator(buildUniverse(), { random: seeded(22) });
    const stepsPerSecond = 60;
    let previous = Array.from({ length: sim.count }, (_, i) => sim.exactPrice(i));
    const changes: number[] = [];
    for (let second = 0; second < 600; second++) {
      for (let n = 0; n < stepsPerSecond; n++) sim.step();
      const now = Array.from({ length: sim.count }, (_, i) => sim.exactPrice(i));
      now.forEach((price, i) => {
        changes.push(price / (previous[i] ?? price) - 1);
      });
      previous = now;
    }
    const mean = changes.reduce((a, b) => a + b, 0) / changes.length;
    const deviation = Math.sqrt(changes.reduce((a, b) => a + (b - mean) ** 2, 0) / changes.length);
    console.log(`volatility per second: ${(deviation * 100).toFixed(4)} %`);
    expect(deviation).toBeGreaterThanOrEqual(0.0005);
    expect(deviation).toBeLessThanOrEqual(0.001);
  });
});

describe('breadth', () => {
  it('counts the first n stocks by the change a quote carries', () => {
    const sim = new Simulator(buildUniverse(UNIVERSE_SIZE), { random: seeded(23) });
    for (let n = 0; n < 300; n++) sim.step();
    for (const n of [1, 151, 1000, 20_000]) {
      const counts = { advancing: 0, declining: 0, unchanged: 0 };
      for (let i = 0; i < n; i++) {
        const change = sim.quote(i).change;
        if (change > 0) counts.advancing++;
        else if (change < 0) counts.declining++;
        else counts.unchanged++;
      }
      expect(sim.breadth(n)).toEqual(counts);
      expect(counts.advancing + counts.declining + counts.unchanged).toBe(n);
    }
  });
});

describe('rank', () => {
  const stock = (symbol: string, referencePrice: number): Stock => ({
    symbol,
    name: symbol,
    sector: 'X',
    referencePrice,
    marketCap: 1,
    averageVolume: 1_000_000,
  });
  // Plain JS string order (UTF-16 code units), as the contract says.
  const bySymbol = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

  it.each(['price', 'change', 'changePercent'] as const)(
    'orders the first n stocks by the %s a quote carries, ties in symbol order',
    (by) => {
      const sim = new Simulator(buildUniverse(UNIVERSE_SIZE), { random: seeded(31) });
      for (let i = 0; i < 300; i++) sim.step();
      for (const n of [1, 151, 1000, 20_000]) {
        const symbols = sim.rank(by, n);
        expect(symbols).toHaveLength(n);
        const expected = Array.from({ length: n }, (_, i) => sim.quote(i))
          .sort((a, b) => a[by] - b[by] || bySymbol(a.symbol, b.symbol))
          .map((q) => q.symbol);
        expect(symbols).toEqual(expected);
      }
    },
  );

  it('orders by price, change and change % differently when they differ', () => {
    const sim = new Simulator([stock('BIG', 1000), stock('MID', 100), stock('SML', 10)], {
      random: () => 0, // every move is down by the same share
    });
    for (let i = 0; i < 300; i++) sim.step();
    expect(sim.rank('price', 3)).toEqual(['SML', 'MID', 'BIG']);
    // The largest stock lost the most cents.
    expect(sim.rank('change', 3)).toEqual(['BIG', 'MID', 'SML']);
    const percents = [0, 1, 2].map((i) => sim.quote(i).changePercent);
    expect(Math.max(...percents)).toBeLessThan(0);
  });

  it('breaks ties by symbol in UTF-16 code unit order', () => {
    const sim = new Simulator(
      ['ZA', 'Z', 'BRK.B', 'BRK.A', 'B', 'A'].map((s) => stock(s, 10)),
      { random: seeded(1) },
    );
    for (const by of ['price', 'change', 'changePercent'] as const) {
      expect(sim.rank(by, 6)).toEqual(['A', 'B', 'BRK.A', 'BRK.B', 'Z', 'ZA']);
    }
    // Only the first n stocks of the universe, still in symbol order.
    expect(sim.rank('price', 3)).toEqual(['BRK.B', 'Z', 'ZA']);
  });

  it('puts equal cents together even when the unrounded prices differ', () => {
    const sim = new Simulator([stock('B', 10), stock('A', 10.004), stock('C', 9.99)]);
    expect(sim.rank('price', 3)).toEqual(['C', 'A', 'B']);
  });

  it('covers what exists when n is above the universe, and nothing at 0', () => {
    const sim = new Simulator(buildUniverse(150), { random: seeded(2) });
    expect(sim.rank('price', 20_000)).toHaveLength(150);
    expect(new Set(sim.rank('price', 20_000)).size).toBe(150);
    expect(sim.rank('price', 0)).toEqual([]);
  });

  it('sorts once per (by, n) and step: later calls in the same step share the result', () => {
    const sim = new Simulator(buildUniverse(1000), { random: seeded(3) });
    const sort = vi.spyOn(Array.prototype, 'sort');
    const first = sim.rank('price', 500);
    const sortsForOne = sort.mock.calls.length;
    expect(sortsForOne).toBeGreaterThan(0);
    expect(sim.rank('price', 500)).toBe(first);
    expect(sort.mock.calls.length).toBe(sortsForOne);
    // Another key or size is its own order.
    expect(sim.rank('change', 500)).not.toBe(first);
    expect(sim.rank('price', 400)).not.toBe(first);
    sort.mockRestore();
  });

  it('takes a new order after the next step', () => {
    const sim = new Simulator(buildUniverse(1000), { random: seeded(4) });
    const first = sim.rank('changePercent', 1000);
    sim.step();
    const second = sim.rank('changePercent', 1000);
    expect(second).not.toBe(first);
    expect(sim.rank('changePercent', 1000)).toBe(second);
  });
});

describe('volume', () => {
  const stock = (symbol: string, averageVolume: number): Stock => ({
    symbol,
    name: symbol,
    sector: 'X',
    referencePrice: 100,
    marketCap: 1,
    averageVolume,
  });

  it('starts at 0 and only grows through 600 seeded steps', () => {
    const sim = new Simulator(buildUniverse(), { random: seeded(41) });
    const last = new Float64Array(sim.count);
    for (let i = 0; i < sim.count; i++) expect(sim.quote(i).volume).toBe(0);
    for (let step = 0; step < 600; step++) {
      sim.step();
      for (let i = 0; i < sim.count; i++) {
        const volume = sim.quote(i).volume;
        expect(Number.isInteger(volume)).toBe(true);
        expect(volume).toBeGreaterThanOrEqual(last[i] as number);
        last[i] = volume;
      }
    }
    for (let i = 0; i < sim.count; i++) expect(last[i]).toBeGreaterThan(0);
  });

  it('one simulated minute trades about the average volume / 390 (0.5 to 5 times)', () => {
    const stocks = buildUniverse();
    const sim = new Simulator(stocks, { random: seeded(42) });
    for (let step = 0; step < 3600; step++) sim.step(); // 60 steps/s for 60 s
    let traded = 0;
    let expected = 0;
    for (let i = 0; i < stocks.length; i++) {
      traded += sim.quote(i).volume;
      expected += (stocks[i] as Stock).averageVolume / 390;
    }
    expect(traded).toBeGreaterThan(0.5 * expected);
    expect(traded).toBeLessThan(5 * expected);
  });

  it('a stock that moves more trades more than one with the same average volume', () => {
    // Even draws (stock A) sit at the middle of the push, odd draws (stock B) at its end.
    let calls = 0;
    const random = () => (calls++ % 2 === 0 ? 0.5 : 0.999999);
    const sim = new Simulator([stock('A', 50_000_000), stock('B', 50_000_000)], { random });
    for (let step = 0; step < 600; step++) sim.step();
    expect(sim.quote(1).volume).toBeGreaterThan(sim.quote(0).volume);
  });
});

describe('session low and high', () => {
  it('start at the reference price and bound the price and the reference after 600 steps', () => {
    const sim = new Simulator(buildUniverse(), { random: seeded(43) });
    for (let i = 0; i < sim.count; i++) {
      const q = sim.quote(i);
      const ref = (sim.stocks[i] as Stock).referencePrice;
      expect(q.low).toBe(ref);
      expect(q.high).toBe(ref);
    }
    const lows = new Float64Array(sim.count).fill(Number.POSITIVE_INFINITY);
    const highs = new Float64Array(sim.count);
    for (let step = 0; step < 600; step++) {
      sim.step();
      for (let i = 0; i < sim.count; i++) {
        const price = sim.quote(i).price;
        lows[i] = Math.min(lows[i] as number, price);
        highs[i] = Math.max(highs[i] as number, price);
      }
    }
    for (let i = 0; i < sim.count; i++) {
      const q = sim.quote(i);
      const ref = (sim.stocks[i] as Stock).referencePrice;
      expect(q.low).toBeLessThanOrEqual(q.price);
      expect(q.price).toBeLessThanOrEqual(q.high);
      expect(q.low).toBeLessThanOrEqual(ref);
      expect(ref).toBeLessThanOrEqual(q.high);
      // exactly the extremes seen (the reference counts too)
      expect(q.low).toBe(Math.min(lows[i] as number, ref));
      expect(q.high).toBe(Math.max(highs[i] as number, ref));
      expect(decimals(q.low) && decimals(q.high)).toBe(true);
    }
  });
});

describe('spark', () => {
  it('has 32 prices of the 1D history, the last equal to the live price', () => {
    const now = 1_797_517_800_000;
    const sim = new Simulator(buildUniverse(), { random: seeded(44), now: () => now });
    for (let i = 0; i < 50; i++) sim.step();
    for (const index of [0, 1, 150]) {
      const spark = sim.spark(index);
      const price = sim.quote(index).price;
      expect(spark).toHaveLength(32);
      expect(spark.at(-1)).toBe(price);
      const full = history((sim.stocks[index] as Stock).symbol, '1D', price, now).points;
      expect(spark).toEqual(
        Array.from(
          { length: 32 },
          (_, i) => (full[Math.floor((i * 287) / 31)] as { price: number }).price,
        ),
      );
      for (const p of spark) expect(p).toBeGreaterThanOrEqual(0.01);
    }
  });
});

describe('summary', () => {
  const bySymbol = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

  function reference(sim: Simulator, n: number) {
    const quotes = Array.from({ length: n }, (_, i) => sim.quote(i));
    const sectors = new Map<
      string,
      { count: number; adv: number; dec: number; hundredths: number }
    >();
    for (const [i, q] of quotes.entries()) {
      const sector = (sim.stocks[i] as Stock).sector;
      const e = sectors.get(sector) ?? { count: 0, adv: 0, dec: 0, hundredths: 0 };
      e.count++;
      if (q.change > 0) e.adv++;
      else if (q.change < 0) e.dec++;
      e.hundredths += Math.round(q.changePercent * 100);
      sectors.set(sector, e);
    }
    const sortedSectors = [...sectors].map(([sector, e]) => ({
      sector,
      count: e.count,
      advancing: e.adv,
      declining: e.dec,
      changePercent: Math.round(e.hundredths / e.count) / 100,
    }));
    sortedSectors.sort((a, b) => b.changePercent - a.changePercent || bySymbol(a.sector, b.sector));
    const gainers = quotes
      .filter((q) => q.changePercent > 0)
      .sort((a, b) => b.changePercent - a.changePercent || bySymbol(a.symbol, b.symbol))
      .slice(0, 3)
      .map((q) => ({ symbol: q.symbol, changePercent: q.changePercent }));
    const losers = quotes
      .filter((q) => q.changePercent < 0)
      .sort((a, b) => a.changePercent - b.changePercent || bySymbol(a.symbol, b.symbol))
      .slice(0, 3)
      .map((q) => ({ symbol: q.symbol, changePercent: q.changePercent }));
    const mostActive = quotes
      .map((q, i) => ({
        symbol: q.symbol,
        volume: q.volume,
        averageVolume: (sim.stocks[i] as Stock).averageVolume,
      }))
      .sort((a, b) => b.volume - a.volume || bySymbol(a.symbol, b.symbol))
      .slice(0, 5);
    return { sectors: sortedSectors, gainers, losers, mostActive };
  }

  it('matches the quotes for several sizes: sectors, gainers, losers, most active', () => {
    const sim = new Simulator(buildUniverse(UNIVERSE_SIZE), { random: seeded(51) });
    for (let i = 0; i < 400; i++) sim.step();
    for (const n of [1, 3, 151, 1000, 20_000]) {
      const summary = sim.summary(n);
      expect(summary.count).toBe(n);
      const { sectors, gainers, losers, mostActive } = reference(sim, n);
      expect(summary.sectors).toEqual(sectors);
      expect(summary.gainers).toEqual(gainers);
      expect(summary.losers).toEqual(losers);
      expect(summary.mostActive).toEqual(mostActive);
      expect(summary.sectors.reduce((sum, s) => sum + s.count, 0)).toBe(n);
    }
  });

  it('agrees with breadth on advancing and declining', () => {
    const sim = new Simulator(buildUniverse(), { random: seeded(52) });
    for (let i = 0; i < 100; i++) sim.step();
    const summary = sim.summary(151);
    const breadth = sim.breadth(151);
    expect(summary.sectors.reduce((s, e) => s + e.advancing, 0)).toBe(breadth.advancing);
    expect(summary.sectors.reduce((s, e) => s + e.declining, 0)).toBe(breadth.declining);
  });

  it('has empty gainers and losers when nothing moved, and fewer than 5 active under 5 stocks', () => {
    const sim = new Simulator(buildUniverse(), { random: seeded(53) });
    const flat = sim.summary(151);
    expect(flat.gainers).toEqual([]);
    expect(flat.losers).toEqual([]);
    expect(flat.mostActive).toHaveLength(5);
    // all volumes are 0: the 5 first in symbol order
    const symbols = Array.from({ length: 151 }, (_, i) => sim.quote(i).symbol).sort(bySymbol);
    expect(flat.mostActive.map((a) => a.symbol)).toEqual(symbols.slice(0, 5));
    expect(sim.summary(3).mostActive).toHaveLength(3);
  });

  it('breaks ties in symbol order and sorts sectors by name on equal averages', () => {
    const make = (symbol: string, sector: string): Stock => ({
      symbol,
      name: symbol,
      sector,
      referencePrice: 100,
      marketCap: 1,
      averageVolume: 1000,
    });
    const sim = new Simulator([make('ZZ', 'Beta'), make('B', 'Beta'), make('A', 'Alpha')], {
      random: () => 0.999999, // every stock moves up by the same share
    });
    for (let i = 0; i < 300; i++) sim.step();
    const summary = sim.summary(3);
    expect(summary.gainers.map((m) => m.symbol)).toEqual(['A', 'B', 'ZZ']);
    expect(summary.mostActive.map((m) => m.symbol)).toEqual(['A', 'B', 'ZZ']);
    expect(summary.sectors.map((s) => s.sector)).toEqual(['Alpha', 'Beta']);
    // Same averages for both sectors: name order decides.
    expect(summary.sectors[0]?.changePercent).toBe(summary.sectors[1]?.changePercent);
  });

  it('is computed once per n and step, and again after the next step', () => {
    const sim = new Simulator(buildUniverse(1000), { random: seeded(54) });
    const first = sim.summary(500);
    expect(sim.summary(500)).toBe(first);
    expect(sim.summary(400)).not.toBe(first);
    sim.step();
    expect(sim.summary(500)).not.toBe(first);
  });

  it('computes a summary over 20,000 stocks in under 10 ms on average (20 runs)', () => {
    const sim = new Simulator(buildUniverse(UNIVERSE_SIZE), { random: seeded(55) });
    for (let i = 0; i < 100; i++) sim.step();
    sim.summary(20_000); // warm up
    let total = 0;
    for (let run = 0; run < 20; run++) {
      sim.step(); // a new step empties the memo, so every run does the whole pass
      const started = performance.now();
      sim.summary(20_000);
      total += performance.now() - started;
    }
    const average = total / 20;
    console.log(`summary over 20,000 stocks: ${average.toFixed(2)} ms on average (20 runs)`);
    expect(average).toBeLessThan(10);
  });
});

describe('rank by volume', () => {
  it('orders the first n stocks by volume, ties in symbol order', () => {
    const sim = new Simulator(buildUniverse(UNIVERSE_SIZE), { random: seeded(61) });
    for (let i = 0; i < 300; i++) sim.step();
    for (const n of [1, 151, 1000, 20_000]) {
      const expected = Array.from({ length: n }, (_, i) => sim.quote(i))
        .sort(
          (a, b) => a.volume - b.volume || (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0),
        )
        .map((q) => q.symbol);
      expect(sim.rank('volume', n)).toEqual(expected);
    }
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The chart's file is only reached through `import('./PriceChart.tsx')`; the mock decides
// whether that import fails.
let failing = true;

beforeEach(() => {
  vi.resetModules();
  failing = true;
  vi.doMock('./PriceChart.tsx', () => {
    if (failing) throw new Error('chunk failed to load');
    return { default: () => null };
  });
});

afterEach(() => {
  vi.doUnmock('./PriceChart.tsx');
});

const load = () => import('./lazyChart.ts');

/** Starts the import behind a lazy component, as React does, and waits for it to settle. */
async function attempt(component: unknown): Promise<void> {
  const lazy = component as { _payload: unknown; _init: (p: unknown) => unknown };
  try {
    lazy._init(lazy._payload);
  } catch (thrown) {
    if (thrown && typeof (thrown as Promise<unknown>).then === 'function') {
      await (thrown as Promise<unknown>).then(
        () => {},
        () => {},
      );
    }
  }
}

describe('importKeepsFailing', () => {
  it('is false at the start', async () => {
    const { importKeepsFailing } = await load();
    expect(importKeepsFailing()).toBe(false);
  });

  it('is false after one failed import', async () => {
    const { currentChart, importKeepsFailing } = await load();
    await attempt(currentChart());
    expect(importKeepsFailing()).toBe(false);
  });

  it('is true after two failed imports in a row', async () => {
    const { currentChart, renewChart, importKeepsFailing } = await load();
    await attempt(currentChart());
    await attempt(renewChart());
    expect(importKeepsFailing()).toBe(true);
  });

  it('is reset by an import that works', async () => {
    const { currentChart, renewChart, importKeepsFailing } = await load();
    await attempt(currentChart());
    failing = false;
    await attempt(renewChart());
    expect(importKeepsFailing()).toBe(false);
    failing = true;
    await attempt(renewChart());
    expect(importKeepsFailing()).toBe(false);
  });
});

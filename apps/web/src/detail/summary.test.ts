import { describe, expect, it } from 'vitest';
import { summarize } from './summary.ts';

const pts = (...prices: number[]) => prices.map((price, i) => ({ ts: i * 1000, price }));

describe('summarize', () => {
  it('states first, last, change, low and high', () => {
    expect(summarize('Apple Inc.', '1W', pts(100, 99, 103, 102.5))).toBe(
      'Apple Inc. over the past week: from $100.00 to $102.50, up $2.50 (+2.50%). Low $99.00, high $103.00.',
    );
  });

  it('says down for a fall', () => {
    expect(summarize('Apple Inc.', '1M', pts(100, 97.5))).toBe(
      'Apple Inc. over the past month: from $100.00 to $97.50, down $2.50 (−2.50%). Low $97.50, high $100.00.',
    );
  });

  it('says unchanged when equal', () => {
    expect(summarize('Apple Inc.', '1D', pts(100, 101, 100))).toContain(
      'over the past day: from $100.00 to $100.00, unchanged. Low $100.00, high $101.00.',
    );
  });

  it('names the year', () => {
    expect(summarize('X', '1Y', pts(1, 2))).toContain('over the past year');
  });
});

import { describe, expect, it } from 'vitest';
import {
  direction,
  formatChange,
  formatChangePercent,
  formatCount,
  formatMarketCap,
  formatPrice,
  formatRangePrice,
  formatVolume,
} from './format.ts';

describe('formatters', () => {
  it('formats prices', () => {
    expect(formatPrice(231.04)).toBe('$231.04');
    expect(formatPrice(4512.3)).toBe('$4,512.30');
    expect(formatPrice(0.5)).toBe('$0.50');
  });

  it('up: sign and direction', () => {
    expect(formatChange(1.24)).toBe('+1.24');
    expect(formatChangePercent(0.54)).toBe('+0.54%');
    expect(direction(1.24)).toBe('up');
  });

  it('down: the real minus sign U+2212', () => {
    expect(formatChange(-2.13)).toBe('−2.13');
    expect(formatChangePercent(-0.51)).toBe('−0.51%');
    expect(formatChange(-2.13).charCodeAt(0)).toBe(0x2212);
    expect(direction(-2.13)).toBe('down');
  });

  it('unchanged: no sign, no direction', () => {
    expect(formatChange(0)).toBe('0.00');
    expect(formatChangePercent(0)).toBe('0.00%');
    expect(formatChange(-0)).toBe('0.00');
    expect(formatChange(-0.001)).toBe('0.00');
    expect(direction(0)).toBe('flat');
  });

  it('not a number: an em dash', () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, undefined, null]) {
      expect(formatPrice(value)).toBe('—');
      expect(formatChange(value)).toBe('—');
      expect(formatChangePercent(value)).toBe('—');
      expect(direction(value)).toBe('flat');
    }
  });

  it('formats counts with a thousands separator', () => {
    expect(formatCount(5000)).toBe('5,000');
  });
});

describe('day figures', () => {
  it('volume is compact with three significant digits', () => {
    expect(formatVolume(12_400_000)).toBe('12.4M');
    expect(formatVolume(850_000)).toBe('850K');
    expect(formatVolume(1_210_000_000)).toBe('1.21B');
    expect(formatVolume(640)).toBe('640');
    expect(formatVolume(undefined)).toBe('—');
  });

  it('market cap is compact dollars', () => {
    expect(formatMarketCap(3.48e12)).toBe('$3.48T');
    expect(formatMarketCap(675e9)).toBe('$675B');
    expect(formatMarketCap(12.3e9)).toBe('$12.3B');
    expect(formatMarketCap(850e6)).toBe('$850M');
    expect(formatMarketCap(undefined)).toBe('—');
  });

  it('range ends are prices without the dollar sign', () => {
    expect(formatRangePrice(229.12)).toBe('229.12');
    expect(formatRangePrice(4498.7)).toBe('4,498.70');
  });
});

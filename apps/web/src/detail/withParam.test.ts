import { describe, expect, it } from 'vitest';
import { withParam } from './withParam.ts';

describe('withParam', () => {
  it('keeps the other parameters as written', () => {
    expect(withParam('note=a%20b&range=1D&x=1', 'range', '1W')).toBe('note=a%20b&range=1W&x=1');
  });

  it('adds range at the end when missing', () => {
    expect(withParam('note=a%20b', 'range', '1M')).toBe('note=a%20b&range=1M');
  });

  it('removes an unknown range without touching the rest', () => {
    expect(withParam('note=a%20b&range=5Y', 'range', null)).toBe('note=a%20b');
  });

  it('keeps plus signs, odd encodings and empty parts byte for byte', () => {
    expect(withParam('a=1+2&&b=%7e&range=1D', 'range', '1Y')).toBe('a=1+2&&b=%7e&range=1Y');
  });

  it('keeps the place of the range and drops repeated ones', () => {
    expect(withParam('range=1D&a=1&range=1W', 'range', '1M')).toBe('range=1M&a=1');
    expect(withParam('a=1&range=1D&range=1W', 'range', null)).toBe('a=1');
  });

  it('treats a range with no value as a range', () => {
    expect(withParam('range&a=1', 'range', '1W')).toBe('range=1W&a=1');
    expect(withParam('a=1&range=', 'range', null)).toBe('a=1');
  });

  it('does not take another name for range', () => {
    expect(withParam('ranges=1&xrange=2', 'range', '1D')).toBe('ranges=1&xrange=2&range=1D');
  });

  it('handles an empty query and a query of only range', () => {
    expect(withParam('', 'range', '1W')).toBe('range=1W');
    expect(withParam('', 'range', null)).toBe('');
    expect(withParam('range=1D', 'range', '1W')).toBe('range=1W');
    expect(withParam('range=5Y', 'range', null)).toBe('');
  });

  it('accepts a leading question mark', () => {
    expect(withParam('?a=1', 'range', '1W')).toBe('a=1&range=1W');
  });
});

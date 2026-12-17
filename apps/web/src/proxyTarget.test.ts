import { describe, expect, it } from 'vitest';
import { checkApiUrl, DEFAULT_API_PROXY_TARGET, devCacheDir, proxyTarget } from '../vite.config.ts';

describe('proxyTarget', () => {
  it('uses the default when unset', () => {
    expect(proxyTarget(undefined)).toBe('http://127.0.0.1:8080');
    expect(proxyTarget('')).toBe(DEFAULT_API_PROXY_TARGET);
  });

  it('uses a value as is', () => {
    expect(proxyTarget('http://127.0.0.1:8180')).toBe('http://127.0.0.1:8180');
  });
});

describe('devCacheDir', () => {
  it('leaves the default when unset or empty', () => {
    expect(devCacheDir(undefined)).toBeUndefined();
    expect(devCacheDir('  ')).toBeUndefined();
  });

  it('uses a value as is', () => {
    expect(devCacheDir('/tmp/vite-e2e')).toBe('/tmp/vite-e2e');
  });
});

describe('checkApiUrl', () => {
  it('returns the trimmed value it checked', () => {
    expect(checkApiUrl(' https://api.example.com ')).toBe('https://api.example.com');
  });

  const form = 'https://api.example.com';
  it.each([
    'api.example.com',
    'ftp://example.com',
    'https://api.example.com/?x=1',
    'https://api.example.com#a',
  ])('refuses %s, naming the setting and the form', (value) => {
    expect(() => checkApiUrl(value)).toThrow(/VITE_API_URL/);
    expect(() => checkApiUrl(value)).toThrow(form);
  });

  it.each([
    'https://api.example.com/',
    'http://127.0.0.1:8280',
    'https://example.com/trading',
    '',
    undefined,
  ])('accepts %s', (value) => {
    expect(checkApiUrl(value)).toBe(value);
  });
});

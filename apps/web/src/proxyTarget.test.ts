import { describe, expect, it } from 'vitest';
import { DEFAULT_API_PROXY_TARGET, proxyTarget } from '../vite.config.ts';

describe('proxyTarget', () => {
  it('uses the default when unset', () => {
    expect(proxyTarget(undefined)).toBe('http://127.0.0.1:8080');
    expect(proxyTarget('')).toBe(DEFAULT_API_PROXY_TARGET);
  });

  it('uses a value as is', () => {
    expect(proxyTarget('http://127.0.0.1:8180')).toBe('http://127.0.0.1:8180');
  });
});

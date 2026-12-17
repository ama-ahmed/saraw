import { describe, expect, it } from 'vitest';
import { apiUrl, socketUrl } from './address.ts';

describe('socket address', () => {
  it('uses the page origin when VITE_API_URL is empty', () => {
    expect(socketUrl('', 'http://localhost:5173')).toBe('ws://localhost:5173/ws?v=1');
    expect(socketUrl(undefined, 'https://app.example.com')).toBe('wss://app.example.com/ws?v=1');
  });

  it('uses VITE_API_URL for a separate server, without a trailing slash', () => {
    expect(socketUrl('https://api.example.com', 'http://localhost:5173')).toBe(
      'wss://api.example.com/ws?v=1',
    );
    expect(socketUrl('http://api.example.com:8080/', 'http://x')).toBe(
      'ws://api.example.com:8080/ws?v=1',
    );
  });
});

describe('REST address', () => {
  it('uses the page origin without VITE_API_URL', () => {
    expect(apiUrl('/api/stocks', '', 'http://localhost:5173')).toBe(
      'http://localhost:5173/api/stocks',
    );
    expect(apiUrl('/api/stocks', undefined, 'https://app.example.com')).toBe(
      'https://app.example.com/api/stocks',
    );
  });

  it('uses VITE_API_URL without a trailing slash', () => {
    expect(apiUrl('/api/stocks', 'https://api.example.com/', 'http://localhost:5173')).toBe(
      'https://api.example.com/api/stocks',
    );
  });
});

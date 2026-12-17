import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';

// The contract's examples (docs/api/examples) are the expected output.
function example(name: string): unknown {
  const url = new URL(`../../../docs/api/examples/${name}`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8'));
}

describe('GET /health', () => {
  it('answers exactly as documented in the contract', async () => {
    const app = buildApp();
    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(example('rest/get-health.json'));
  });
});

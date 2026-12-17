/**
 * Reads CORS_ORIGIN: one origin, `http` or `https` with a host and an optional port. A single
 * trailing `/` is accepted. Returns the origin as browsers write it, or undefined when unset.
 */
export function parseCorsOrigin(raw: string | undefined): string | undefined {
  if (raw === undefined || raw.trim() === '') return undefined;
  const text = raw.trim();
  const fail = (): never => {
    throw new Error(
      `Invalid CORS_ORIGIN "${raw}": CORS_ORIGIN must be an origin such as https://app.example.com`,
    );
  };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return fail();
  }
  const bare = text.endsWith('/') ? text.slice(0, -1) : text;
  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.hostname === '' ||
    url.pathname !== '/' ||
    url.search !== '' ||
    url.hash !== '' ||
    url.username !== '' ||
    url.password !== '' ||
    bare.endsWith('/') ||
    bare.includes('?') ||
    bare.includes('#')
  ) {
    return fail();
  }
  return url.origin;
}

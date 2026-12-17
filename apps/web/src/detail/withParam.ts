/**
 * Sets or removes one parameter of a raw query string and copies every other part byte for byte
 * (no decoding, no re-encoding, same order). The first part named `name` is replaced in place
 * (or removed when `value` is null) and repeated ones are dropped; a missing one is appended.
 * `search` may start with `?`; the result never does.
 */
export function withParam(search: string, name: string, value: string | null): string {
  const query = search.startsWith('?') ? search.slice(1) : search;
  const parts = query === '' ? [] : query.split('&');
  const out: string[] = [];
  let placed = false;
  for (const part of parts) {
    const eq = part.indexOf('=');
    const key = eq === -1 ? part : part.slice(0, eq);
    if (key !== name) {
      out.push(part);
      continue;
    }
    if (placed || value === null) continue;
    out.push(`${name}=${encodeURIComponent(value)}`);
    placed = true;
  }
  if (!placed && value !== null) out.push(`${name}=${encodeURIComponent(value)}`);
  return out.join('&');
}

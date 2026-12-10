// Shared helpers for the graph tests: the v1 oracle hook, strict comparison
// and a seeded generator. The oracle hook, generator and small utilities
// come from ../shared/helpers and are re-exported here.
//
// Why a strict comparison: JSON.stringify is the first check, but it hides
// -0, NaN versus null and undefined-valued keys, so `shape()` is used too.
export { useV1, errorName, deepFreeze, type Rng, makeRng } from '../shared/helpers';

/**
 * An exact encoding of a value: -0 is "-0", NaN and undefined are spelled
 * out, keys keep their order, undefined-valued keys and array holes show.
 * Works across realms (v1's objects come from the oracle's window).
 */
export function shape(v: unknown): string {
  if (v === undefined) return 'undefined';
  if (v === null) return 'null';
  switch (typeof v) {
    case 'number':
      return Object.is(v, -0) ? '-0' : String(v);
    case 'string':
      return JSON.stringify(v);
    case 'boolean':
      return String(v);
    case 'bigint':
      return `${v}n`;
    case 'symbol':
      return 'symbol';
    case 'function':
      return 'function';
    default:
  }
  if (Array.isArray(v)) {
    const parts: string[] = [];
    for (let i = 0; i < v.length; i++) parts.push(i in v ? shape(v[i]) : '<hole>');
    return `[${parts.join(',')}]`;
  }
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .map((k) => `${JSON.stringify(k)}:${shape(o[k])}`)
    .join(',')}}`;
}

// ---------------------------------------------------------------------------
// Seeded randomness (mulberry32). No dependency, fixed seeds, so a failure
// reproduces with the same case index.

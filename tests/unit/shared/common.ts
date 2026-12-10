// Small helpers every unit-test area uses: a seeded random generator, a deep
// freeze and the name of a thrown value. No oracle, no DOM.

/** The name of what was thrown, read without `instanceof` (an error from
 * another realm is not an `Error` of this one). */
export function errorName(e: unknown): string {
  return e !== null && typeof e === 'object' && 'name' in e
    ? String((e as { name: unknown }).name)
    : typeof e;
}

export function deepFreeze<T>(v: T): T {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze((v as Record<string, unknown>)[k]);
  }
  return v;
}

// ---------------------------------------------------------------------------
// Seeded randomness (mulberry32). No dependency, fixed seeds, so a failure
// reproduces with the same case index.

export type Rng = {
  next(): number;
  int(n: number): number;
  range(lo: number, hi: number): number;
  chance(p: number): boolean;
  pick<T>(items: readonly T[]): T;
  shuffle<T>(items: readonly T[]): T[];
};

// `next`, `int`, `chance` and `pick` draw exactly the numbers the per-area
// copies drew, so every seeded case keeps its inputs; `range` and `shuffle`
// are only called by the sync and tidy tests.
export function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number): number => Math.floor(next() * n);
  return {
    next,
    int,
    range: (lo, hi) => lo + int(hi - lo + 1),
    chance: (p) => next() < p,
    pick: (items) => items[int(items.length)] as never,
    shuffle: (items) => {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(i + 1);
        [out[i], out[j]] = [out[j] as never, out[i] as never];
      }
      return out;
    },
  };
}

// The v1 oracle hook, for the areas whose tests still compare with v1. The
// helpers every area uses (seeded random generator, deep freeze, error name)
// live in ./common, and are re-exported here for those areas.
import { afterAll, beforeAll } from 'vitest';
import { loadV1Oracle, type V1Oracle } from '../../support/v1-oracle';

/** One shared oracle per test file. Each test sets the v1 state it needs
 * (the schema functions are pure, so there a fresh window per test would only
 * cost time). */
export function useV1(): () => V1Oracle {
  let v1: V1Oracle | null = null;
  beforeAll(async () => {
    v1 = await loadV1Oracle();
  });
  afterAll(async () => {
    await v1?.close();
    v1 = null;
  });
  return () => {
    if (!v1) throw new Error('the v1 oracle is not loaded yet');
    return v1;
  };
}

export { errorName, deepFreeze, makeRng, type Rng } from './common';

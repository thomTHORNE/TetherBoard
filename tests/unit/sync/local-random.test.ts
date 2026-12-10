// Seeded random localStorage contents through the model of startLocal: messy
// stores (wrong types, null boards, arrays, falsy bodies), old single-board
// keys, last-board and hash choices. checkLocal records what parseLocalStore,
// entriesFromLocal and pickInitialBoard answer for each.
import { describe, expect, it } from 'vitest';
import { useSnapshot } from '../shared/snapshot';
import { genLegacyRaw, genLocalRaw, IDS } from './gen';
import { makeRng } from './helpers';
import { checkLocal, tally, type LocalSeed } from './rig';

const snap = useSnapshot();

const PER_CHUNK = 100;
const CHUNKS = 3;
const outcomes = new Set<string>();

function seedFor(n: number): LocalSeed {
  const rng = makeRng(0x10ca1000 + n);
  const seed: LocalSeed = {};
  const boards = genLocalRaw(rng);
  const legacy = genLegacyRaw(rng);
  if (boards !== null) seed.boards = boards;
  if (legacy !== null) seed.legacy = legacy;
  if (rng.chance(0.4)) seed.last = rng.pick([...IDS, 'main', 'missing', '']);
  if (rng.chance(0.4)) seed.hash = '#b-' + rng.pick([...IDS, 'main', 'missing']);
  return seed;
}

describe('random localStorage contents', () => {
  for (let c = 0; c < CHUNKS; c++) {
    it(`cases ${c * PER_CHUNK} to ${(c + 1) * PER_CHUNK - 1}`, { timeout: 120_000 }, () => {
      for (let i = 0; i < PER_CHUNK; i++) {
        const n = c * PER_CHUNK + i;
        const seed = seedFor(n);
        try {
          const r = checkLocal(snap, seed);
          outcomes.add('threw' in r ? 'threw' : r.created ? 'created' : 'opened');
        } catch (e) {
          throw new Error(`case ${n} failed: ${JSON.stringify(seed)}`, { cause: e });
        }
      }
    });
  }

  it('the corpus reached every kind of boot', () => {
    expect([...outcomes].sort()).toEqual(['created', 'opened', 'threw']);
    for (const key of [
      'local-open',
      'local-create',
      'local-throws',
      'local-by-hash',
      'local-by-last',
      'local-by-first',
      'local-migrated',
    ])
      expect(tally.get(key) ?? 0, key).toBeGreaterThanOrEqual(5);
  });

  it('the corpus migrated old boards, and read stores of every kind', () => {
    // Reached through genLocalRaw / genLegacyRaw: check that the generator
    // still produces each input kind, so the test above means something.
    const kinds = new Set<string>();
    for (let n = 0; n < PER_CHUNK * CHUNKS; n++) {
      const s = seedFor(n);
      const raw = s.boards ?? null;
      const parsed = (() => {
        try {
          return JSON.parse(raw || 'null') as { boards?: unknown } | null;
        } catch {
          return undefined;
        }
      })();
      if (parsed === undefined) kinds.add('unparseable');
      else if (parsed === null) kinds.add('empty');
      else if (parsed.boards === null) kinds.add('null-boards');
      else if (Array.isArray(parsed.boards)) kinds.add('array-boards');
      else if (parsed.boards && typeof parsed.boards === 'object') kinds.add('object-boards');
      else kinds.add('other');
      if (s.legacy) kinds.add('has-legacy');
    }
    expect([...kinds].sort()).toEqual([
      'array-boards',
      'empty',
      'has-legacy',
      'null-boards',
      'object-boards',
      'other',
      'unparseable',
    ]);
  });
});

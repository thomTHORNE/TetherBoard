// Properties that state intent: what holds for any input, not just the cases
// the differential tests pick. Seeded, so a failure reproduces. These do not
// need v1 except for remoteBody, which is v1's own function and decides what
// "the same body" means.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadV1Oracle, type V1Oracle } from '../../support/v1-oracle';
import { genData, genJsonData, genLegacyRaw, genLocalRaw, IDS } from './gen';
import {
  deepFreeze,
  entry,
  makeRng,
  mapOf,
  outcome,
  shape,
  type Entry,
  type Rng,
  expectShape,
} from './helpers';
import {
  compareBoards,
  entriesFromLocal,
  mergeSnapshot,
  parseLocalStore,
  pickInitialBoard,
  remoteAction,
  retryDelay,
} from './subject';

let v1: V1Oracle;
beforeAll(async () => {
  v1 = await loadV1Oracle();
});
afterAll(async () => {
  await v1.close();
});

const N = 300;

describe('compareBoards', () => {
  it('is antisymmetric in sign, and sorting does not depend on the starting order', () => {
    const rng = makeRng(0x9201);
    for (let i = 0; i < N; i++) {
      const n = rng.range(2, 7);
      const list = Array.from({ length: n }, (_, k) =>
        entry(`id${k}`, `name ${rng.int(4)}`, rng.pick([0, 1, 2, 3, 100, -4, 1.5])),
      );
      // Drop exact duplicates of (createdAt, name): ties keep the input order.
      const seen = new Set<string>();
      const distinct = list.filter((e) => {
        const key = `${e.createdAt}|${e.name}`;
        return seen.has(key) ? false : (seen.add(key), true);
      });
      for (const a of distinct)
        for (const b of distinct)
          expect(Math.sign(compareBoards(a, b)), `${i}`).toBe(-Math.sign(compareBoards(b, a)) || 0);
      const order = (l: Entry[]): string[] => [...l].sort(compareBoards).map((e) => e.id);
      expect(order(rng.shuffle(distinct)), `case ${i}`).toEqual(order(distinct));
    }
  });
});

describe('retryDelay', () => {
  it('stays in [1500, 3000) for random in [0, 1) and grows with it', () => {
    const rng = makeRng(0x9202);
    let last = -1;
    const xs = Array.from({ length: N }, () => rng.next()).sort((a, b) => a - b);
    for (const r of xs) {
      const d = retryDelay(r);
      expect(d).toBeGreaterThanOrEqual(1500);
      expect(d).toBeLessThan(3000);
      expect(d).toBeGreaterThanOrEqual(last);
      last = d;
    }
  });
});

function genDocs(rng: Rng, ids: readonly string[]): { id: string; data: unknown }[] {
  return ids.map((id) => ({ id, data: deepFreeze(genData(rng)) }));
}

function genPrev(rng: Rng): Map<string, Entry> {
  const ids = rng.shuffle(IDS).slice(0, rng.range(0, 6));
  return mapOf(
    ids.map((id) => entry(id, 'Prev ' + id, rng.int(5), genData(rng) || {}, rng.chance(0.4))),
  );
}

describe('mergeSnapshot', () => {
  it('lists the documents first, then the unsaved boards they do not replace', () => {
    const rng = makeRng(0x9203);
    for (let i = 0; i < N; i++) {
      const prev = genPrev(rng);
      const docIds = rng.shuffle(IDS).slice(0, rng.range(0, 6));
      const docs = genDocs(rng, docIds);
      const merged = mergeSnapshot(prev, docs);
      const keptUnsaved = [...prev.values()].filter((e) => e.unsaved && !docIds.includes(e.id));
      expect([...merged.keys()], `case ${i}`).toEqual([...docIds, ...keptUnsaved.map((e) => e.id)]);
      for (const [id, e] of merged) {
        expect(e.id).toBe(id);
        if (docIds.includes(id)) expect(e.unsaved).toBe(false);
        else expect(e).toBe(prev.get(id));
      }
    }
  });

  it('is idempotent: merging the same snapshot again changes nothing', () => {
    const rng = makeRng(0x9204);
    for (let i = 0; i < N; i++) {
      const prev = genPrev(rng);
      const docs = genDocs(rng, rng.shuffle(IDS).slice(0, rng.range(0, 6)));
      const once = mergeSnapshot(prev, docs);
      const twice = mergeSnapshot(once, docs);
      expect(shape(twice), `case ${i}`).toBe(shape(once));
    }
  });

  it('without documents keeps exactly the unsaved boards', () => {
    const rng = makeRng(0x9205);
    for (let i = 0; i < N; i++) {
      const prev = genPrev(rng);
      const merged = mergeSnapshot(prev, []);
      expect([...merged.keys()]).toEqual(
        [...prev.values()].filter((e) => e.unsaved).map((e) => e.id),
      );
    }
  });

  it('never changes its inputs', () => {
    const rng = makeRng(0x9206);
    for (let i = 0; i < N; i++) {
      const prev = genPrev(rng);
      const docs = genDocs(rng, rng.shuffle(IDS).slice(0, rng.range(0, 5)));
      const before = shape([prev, docs]);
      mergeSnapshot(prev, docs);
      expect(shape([prev, docs])).toBe(before);
    }
  });
});

describe('pickInitialBoard', () => {
  it('never answers with a board that is not there, and answers whenever there is one', () => {
    const rng = makeRng(0x9207);
    for (let i = 0; i < N; i++) {
      const boards = genPrev(rng);
      const hash = rng.pick(['', '#b-' + rng.pick([...IDS, 'zz']), '#x']);
      const last = rng.pick([null, '', ...IDS, 'zz']);
      const before = shape(boards);
      const id = pickInitialBoard(hash, last, boards);
      expect(shape(boards)).toBe(before);
      if (boards.size === 0) expect(id).toBeNull();
      else {
        expect(id).not.toBeNull();
        expect(boards.has(id as string)).toBe(true);
      }
    }
  });

  it('with no usable hash or last board it does not depend on insertion order', () => {
    const rng = makeRng(0x9208);
    for (let i = 0; i < N; i++) {
      const ids = rng.shuffle(IDS).slice(0, rng.range(1, 6));
      // Distinct (createdAt, name), so the order is total.
      const list = ids.map((id, k) => entry(id, `n${k}`, rng.int(3)));
      const a = pickInitialBoard('', null, mapOf(list));
      const b = pickInitialBoard('', null, mapOf(rng.shuffle(list)));
      expect(b, `case ${i}`).toBe(a);
    }
  });
});

/** parseLocalStore, or null where the module throws on a null `boards` (bug 9;
 * where it throws is not fixed: parseLocalStore or entriesFromLocal). */
function tryParse(raw: string | null, legacy: string | null) {
  const out = outcome(() => parseLocalStore(raw, legacy));
  if ('threw' in out) {
    expect(out.threw).toBe('TypeError');
    return null;
  }
  return out.ok as ReturnType<typeof parseLocalStore>;
}

describe('local store', () => {
  it('parsing the store it produced gives it back (as text)', () => {
    const rng = makeRng(0x9209);
    let checked = 0;
    for (let i = 0; i < N; i++) {
      const raw = genLocalRaw(rng);
      const legacy = genLegacyRaw(rng);
      const first = tryParse(raw, legacy);
      if (!first) continue;
      const text = JSON.stringify(first);
      expect(JSON.stringify(parseLocalStore(text, null)), `case ${i}`).toBe(text);
      // And a stored store is never migrated over.
      expect(JSON.stringify(parseLocalStore(text, legacy))).toBe(text);
      checked++;
    }
    expect(checked).toBeGreaterThan(N * 0.8);
  });

  it('lists a board for each key of a store, in key order, with a usable name and createdAt', () => {
    const rng = makeRng(0x920a);
    let listed = 0;
    for (let i = 0; i < N; i++) {
      const store = tryParse(genLocalRaw(rng), genLegacyRaw(rng));
      if (!store || store.boards === null) continue;
      const entries = entriesFromLocal(store);
      expect([...entries.keys()], `case ${i}`).toEqual(Object.keys(store.boards));
      for (const [id, e] of entries) {
        expect(e.id).toBe(id);
        expect(e.unsaved).toBe(false);
        expect(e.name.trim().length).toBeGreaterThan(0);
        expect(e.name.length).toBeLessThanOrEqual(80);
        expect(Number.isNaN(e.createdAt)).toBe(false);
        expect(Object.is(e.createdAt, -0)).toBe(false);
        listed++;
      }
    }
    expect(listed).toBeGreaterThan(100);
  });

  it('a JSON round trip of bodies does not change what is listed', () => {
    const rng = makeRng(0x920b);
    for (let i = 0; i < N; i++) {
      const boards = Object.fromEntries(
        rng
          .shuffle(IDS)
          .slice(0, rng.range(0, 4))
          .map((id) => [id, genJsonData(rng)]),
      );
      const raw = JSON.stringify({ boards });
      const a = [...entriesFromLocal(parseLocalStore(raw, null)).values()];
      const b = [
        ...entriesFromLocal(parseLocalStore(JSON.stringify(JSON.parse(raw)), null)).values(),
      ];
      expect(shape(b)).toBe(shape(a));
    }
  });
});

describe('remoteAction', () => {
  type Input = Parameters<typeof remoteAction>[0];

  function genInput(rng: Rng): Input {
    const ids = rng.shuffle(IDS).slice(0, rng.range(0, 4));
    const boards = mapOf(
      ids.map((id) => entry(id, 'N', 0, deepFreeze(genData(rng) || {}), rng.chance(0.25))),
    );
    const currentId = rng.chance(0.15) ? null : rng.chance(0.2) ? 'ghost' : rng.pick([...IDS]);
    const cur = currentId ? boards.get(currentId) : undefined;
    const r = rng.next();
    const lastSavedJson =
      r < 0.3 && cur ? (v1.fn.remoteBody(cur.data) as string) : r < 0.4 ? null : 'something else';
    return {
      currentId,
      hadCurrent: rng.chance(0.6),
      boards,
      hasPendingWrites: rng.chance(0.3),
      lastSavedJson,
      busy: rng.chance(0.4),
    };
  }

  it('follows its rules for any input', () => {
    const rng = makeRng(0x920c);
    const seen = new Set<string>();
    for (let i = 0; i < N * 2; i++) {
      const input = genInput(rng);
      const before = shape(input);
      const action = remoteAction(input);
      expect(shape(input), 'input unchanged').toBe(before);
      const { currentId, boards } = input;
      const cur = currentId ? boards.get(currentId) : undefined;
      const gone = Boolean(currentId) && !boards.has(currentId as string) && input.hadCurrent;
      const label = `case ${i}: ${action.kind}`;
      // Reopen exactly when the open board was in the last list and is not in this one.
      expect(action.kind === 'reopen', label).toBe(gone);
      if (gone) {
        seen.add('reopen');
        continue;
      }
      if (!cur || cur.unsaved || input.hasPendingWrites) {
        expectShape(action, { kind: 'none' }, label);
        seen.add('none:blocked');
        continue;
      }
      if (input.lastSavedJson === (v1.fn.remoteBody(cur.data) as string)) {
        expectShape(action, { kind: 'none' }, label);
        seen.add('none:same');
        continue;
      }
      expect(action.kind, label).toBe(input.busy ? 'defer' : 'apply');
      expect((action as { data: unknown }).data).toBe(cur.data);
      // Busy changes the verb and nothing else.
      const other = remoteAction({ ...input, busy: !input.busy });
      expect(other.kind).toBe(input.busy ? 'apply' : 'defer');
      expect((other as { data: unknown }).data).toBe(cur.data);
      seen.add(action.kind);
    }
    expect([...seen].sort()).toEqual(['apply', 'defer', 'none:blocked', 'none:same', 'reopen']);
  });

  it('busy does not matter for any other outcome', () => {
    const rng = makeRng(0x920d);
    for (let i = 0; i < N; i++) {
      const input = genInput(rng);
      const a = remoteAction({ ...input, busy: false });
      const b = remoteAction({ ...input, busy: true });
      if (a.kind === 'apply') expect(b.kind).toBe('defer');
      else expectShape(b, a);
    }
  });
});

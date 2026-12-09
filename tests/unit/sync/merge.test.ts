// entryFromDoc and mergeSnapshot against what v1's snapshot handler (line
// 2983) leaves in its `boards` Map. DbSession.push already compares v1's list
// with mergeSnapshot's for every snapshot; these tests pick the cases and also
// state what the functions return.
import { describe, expect, it } from 'vitest';
import {
  body,
  card,
  comparable,
  deepFreeze,
  entry,
  mapOf,
  outcome,
  shape,
  type Entry,
  expectShape,
} from './helpers';
import { snap, useSessions } from './rig';
import { entryFromDoc, mergeSnapshot } from './subject';

const sessions = useSessions();

/** What v1 makes of one document, read from its board list. */
async function v1EntryOf(id: string, data: unknown): Promise<Entry> {
  const s = await sessions.primed();
  await s.push(snap([{ id, data }]));
  const found = s.boards().find(([k]) => k === id);
  expect(found, 'v1 listed the document').toBeDefined();
  return (found as [string, Entry])[1];
}

describe('entryFromDoc', () => {
  it('a normal body: name, createdAt, the body itself, saved', async () => {
    const data = deepFreeze(body('  Plan  ', 42, { cards: [card('c1')] }));
    const e = entryFromDoc('b1', data);
    expectShape(e, { id: 'b1', name: 'Plan', createdAt: 42, data, unsaved: false });
    expect(Object.keys(e)).toEqual(['id', 'name', 'createdAt', 'data', 'unsaved']);
    expect(e.data).toBe(data);
    expect(shape(await v1EntryOf('b1', data))).toBe(shape(e));
  });

  const NAME_CASES: [string, unknown][] = [
    ['padded', '  x  '],
    ['blank', ''],
    ['spaces only', '   \t '],
    ['missing', undefined],
    ['null', null],
    ['zero', 0],
    ['a number', 7],
    ['true', true],
    ['false', false],
    ['an array', ['a', 'b']],
    ['an object', { n: 1 }],
    ['80 characters', 'y'.repeat(80)],
    ['90 characters', 'y'.repeat(90)],
    ['trailing space after the cut', 'z'.repeat(79) + '  tail'],
    ['astral characters at the cut', 'a'.repeat(79) + '\u{1F600}'],
  ];
  it.each(NAME_CASES)('name: %s', async (_label, name) => {
    const data = { name, createdAt: 3 };
    const e = entryFromDoc('b', data);
    expect(shape(e)).toBe(shape(await v1EntryOf('b', data)));
    expect(e.name.length).toBeLessThanOrEqual(80);
    if (name === undefined || name === null || name === '' || name === 0 || name === false) {
      expect(e.name).toBe('Untitled board');
    }
  });

  const CREATED_CASES: [string, unknown][] = [
    ['a number', 7],
    ['zero', 0],
    ['negative zero', -0],
    ['a numeric string', '12'],
    ['an empty string', ''],
    ['a word', 'abc'],
    ['null', null],
    ['missing', undefined],
    ['true', true],
    ['false', false],
    ['an array of one number', [4]],
    ['an empty array', []],
    ['NaN', NaN],
    ['Infinity', Infinity],
    ['the string Infinity', 'Infinity'],
    ['a fraction', 1.5],
    ['negative', -3],
    ['huge', 1e300],
    ['hex text', '0x10'],
    ['an object', { a: 1 }],
  ];
  it.each(CREATED_CASES)('createdAt: %s', async (_label, createdAt) => {
    const data = { name: 'N', createdAt };
    const e = entryFromDoc('b', data);
    expect(shape(e)).toBe(shape(await v1EntryOf('b', data)));
    // `+x || 0` never gives NaN or -0.
    expect(Object.is(e.createdAt, -0)).toBe(false);
    expect(Number.isNaN(e.createdAt)).toBe(false);
  });

  it('a falsy data() becomes an empty body', async () => {
    for (const falsy of [null, undefined, 0, '', false, NaN]) {
      const e = entryFromDoc('b', falsy);
      expectShape(e, {
        id: 'b',
        name: 'Untitled board',
        createdAt: 0,
        data: {},
        unsaved: false,
      });
      expect(shape(await v1EntryOf('b', falsy)), `data ${String(falsy)}`).toBe(shape(e));
    }
    // Each call makes its own empty body.
    expect(entryFromDoc('a', null).data).not.toBe(entryFromDoc('b', null).data);
  });

  it('a truthy data() that is not a plain body is kept as it is', async () => {
    for (const odd of [5, 'str', true, [], [1, 2]]) {
      const e = entryFromDoc('b', odd);
      expect(e.data).toBe(odd);
      expect(shape(await v1EntryOf('b', odd))).toBe(shape(e));
    }
  });

  it('does not change the body it is given', () => {
    const data = deepFreeze(body('N', 1, { cards: [card('c1')] }));
    expect(() => entryFromDoc('b', data)).not.toThrow();
  });

  it('throws what v1 throws for a createdAt unary plus rejects', async () => {
    for (const bad of [10n, Symbol('s')]) {
      const data = { name: 'N', createdAt: bad };
      expect(outcome(() => entryFromDoc('b', data))).toEqual({ threw: 'TypeError' });
      const s = await sessions.primed({ boards: [entry('keep', 'Keep', 1)] });
      const before = s.v1.get('boards');
      const theirs = await s.deliverUnchecked(snap([{ id: 'b', data }]));
      expect(comparable(theirs)).toBe('threw TypeError');
      // v1 had not replaced its list yet.
      expect(s.v1.get('boards')).toBe(before);
      expect(s.boards().map(([k]) => k)).toEqual(['keep']);
    }
  });
});

describe('mergeSnapshot', () => {
  const doc = (id: string, name: string, createdAt: number) => ({
    id,
    data: deepFreeze(body(name, createdAt)),
  });

  it('builds the list from the documents, in document order', async () => {
    const docs = [doc('c', 'C', 3), doc('a', 'A', 1), doc('b', 'B', 2)];
    const merged = mergeSnapshot(new Map(), docs);
    expect([...merged.keys()]).toEqual(['c', 'a', 'b']);
    expect([...merged.values()].every((e) => e.unsaved === false)).toBe(true);
    for (const d of docs) expect(shape(merged.get(d.id))).toBe(shape(entryFromDoc(d.id, d.data)));
    const s = await sessions.primed();
    const info = await s.push(snap(docs));
    expect(shape(info.merged)).toBe(shape(merged));
  });

  it('keeps document order for numeric-looking ids (it is a Map, not an object)', async () => {
    const docs = [doc('10', 'Ten', 1), doc('2', 'Two', 2), doc('1', 'One', 3)];
    expect([...mergeSnapshot(new Map(), docs).keys()]).toEqual(['10', '2', '1']);
    const s = await sessions.primed();
    await s.push(snap(docs));
    expect(s.boards().map(([k]) => k)).toEqual(['10', '2', '1']);
  });

  it('no documents and no unsaved boards: an empty list, a new Map', () => {
    const prev = mapOf([entry('a', 'A', 1)]);
    const merged = mergeSnapshot(prev, []);
    expect(merged.size).toBe(0);
    expect(merged).not.toBe(prev);
    expect(mergeSnapshot(new Map(), [])).not.toBe(mergeSnapshot(new Map(), []));
  });

  it('drops saved boards the snapshot no longer lists', async () => {
    const prev = mapOf([entry('a', 'A', 1), entry('b', 'B', 2)]);
    const merged = mergeSnapshot(prev, [doc('b', 'B', 2)]);
    expect([...merged.keys()]).toEqual(['b']);
    const s = await sessions.primed({ boards: [...prev.values()] });
    await s.push(snap([doc('b', 'B', 2)]));
    expect(s.boards().map(([k]) => k)).toEqual(['b']);
  });

  it('keeps unsaved boards the snapshot does not list, after the documents, in their order', async () => {
    const u1 = entry('u1', 'Draft 1', 50, { cards: [], links: [] }, true);
    const u2 = entry('u2', 'Draft 2', 60, { cards: [], links: [] }, true);
    const prev = mapOf([entry('old', 'Old', 1), u1, entry('a', 'A', 2), u2]);
    const merged = mergeSnapshot(prev, [doc('z', 'Z', 9), doc('a', 'A', 2)]);
    expect([...merged.keys()]).toEqual(['z', 'a', 'u1', 'u2']);
    // The very same entries: v1 keeps its objects, so later writes to them show.
    expect(merged.get('u1')).toBe(prev.get('u1'));
    expect(merged.get('u2')).toBe(prev.get('u2'));
    const s = await sessions.primed({ boards: [...prev.values()] });
    const before = new Map(s.v1.get('boards') as Map<string, Entry>);
    const info = await s.push(snap([doc('z', 'Z', 9), doc('a', 'A', 2)]));
    expect(shape(info.merged)).toBe(shape(merged));
    const after = s.v1.get('boards') as Map<string, Entry>;
    expect(after.get('u1')).toBe(before.get('u1'));
    expect(after.get('u2')).toBe(before.get('u2'));
  });

  it('a document for an unsaved board replaces it: the board counts as saved', async () => {
    const prev = mapOf([entry('n', 'New', 5, { cards: [], links: [] }, true)]);
    const merged = mergeSnapshot(prev, [doc('n', 'Renamed remotely', 5)]);
    expectShape(merged.get('n'), entryFromDoc('n', doc('n', 'Renamed remotely', 5).data));
    expect(merged.get('n')?.unsaved).toBe(false);
    expect(merged.get('n')).not.toBe(prev.get('n'));
    const s = await sessions.primed({ boards: [...prev.values()] });
    await s.push(snap([doc('n', 'Renamed remotely', 5)]));
    expect(s.boards()[0]?.[1].name).toBe('Renamed remotely');
    expect(s.boards()[0]?.[1].unsaved).toBe(false);
  });

  it('a document id listed twice: the later one wins, in the first one position', async () => {
    const docs = [doc('a', 'First', 1), doc('b', 'B', 2), doc('a', 'Second', 3)];
    const merged = mergeSnapshot(new Map(), docs);
    expect([...merged.keys()]).toEqual(['a', 'b']);
    expect(merged.get('a')?.name).toBe('Second');
    const s = await sessions.primed();
    await s.push(snap(docs));
    expect(s.boards().map(([k, e]) => [k, e.name])).toEqual([
      ['a', 'Second'],
      ['b', 'B'],
    ]);
  });

  it('does not change its inputs', () => {
    const prev = mapOf([entry('a', 'A', 1), entry('u', 'U', 2, {}, true)]);
    const prevShape = shape(prev);
    const docs = deepFreeze([doc('a', 'A2', 1), doc('x', 'X', 3)]);
    const docsShape = shape(docs);
    const merged = mergeSnapshot(prev, docs);
    expect(shape(prev)).toBe(prevShape);
    expect(shape(docs)).toBe(docsShape);
    merged.delete('a');
    merged.set('q', entry('q', 'Q', 0));
    expect(shape(prev)).toBe(prevShape);
  });

  it('each entry from a document is a fresh object holding the document body', () => {
    const d = doc('a', 'A', 1);
    const m1 = mergeSnapshot(new Map(), [d]);
    const m2 = mergeSnapshot(new Map(), [d]);
    expect(m1.get('a')).not.toBe(m2.get('a'));
    expect(m1.get('a')?.data).toBe(d.data);
  });

  it('a document whose data() is empty becomes an empty untitled board', async () => {
    const merged = mergeSnapshot(new Map(), [
      { id: 'n', data: null },
      { id: 'u', data: undefined },
    ]);
    expect(shape([...merged.values()])).toBe(
      shape([entry('n', 'Untitled board', 0, {}), entry('u', 'Untitled board', 0, {})]),
    );
    const s = await sessions.primed();
    await s.push(
      snap([
        { id: 'n', data: null },
        { id: 'u', data: undefined },
      ]),
    );
    expect(shape(s.boards().map(([, e]) => e))).toBe(shape([...merged.values()]));
  });

  it('throws the TypeError v1 throws and v1 keeps its old list', async () => {
    const docs = [doc('ok', 'Ok', 1), { id: 'bad', data: { name: 'x', createdAt: 1n } }];
    expect(outcome(() => mergeSnapshot(new Map(), docs))).toEqual({ threw: 'TypeError' });
    const s = await sessions.primed({ boards: [entry('keep', 'Keep', 1)] });
    const theirs = await s.deliverUnchecked(snap(docs));
    expect(comparable(theirs)).toBe('threw TypeError');
    expect(s.boards().map(([k]) => k)).toEqual(['keep']);
  });
});

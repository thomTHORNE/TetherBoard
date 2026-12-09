// parseLocalStore and entriesFromLocal against v1's startLocal (line 2956),
// which boots for real here: localStorage is seeded, v1 starts with no
// window.claude, and checkLocal compares the store, the board list and the
// board v1 opens with the module's functions (pickInitialBoard included).
import { describe, expect, it } from 'vitest';
import { body, card, comparable, outcome, shape, expectShape } from './helpers';
import { bootLocal, checkLocal, LOCAL_KEY, localModel, OLD_LOCAL_KEY } from './rig';
import { entriesFromLocal, parseLocalStore } from './subject';

const store = (boards: unknown, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ boards, ...extra });

const legacy = (cards: unknown, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ cards, seq: 2, ...extra });

describe('startLocal reads tether-boards-v2', () => {
  it('nothing stored: an empty store, so v1 creates "My first board"', async () => {
    expectShape(parseLocalStore(null, null), { boards: {} });
    expect(entriesFromLocal({ boards: {} }).size).toBe(0);
    const r = await checkLocal({});
    expect(r).toMatchObject({ created: true });
  });

  it('a stored store: its boards, in key order, and the oldest opens', async () => {
    const raw = store({
      b2: body('Second', 20, { cards: [card('x')] }),
      b1: body('First', 10),
      b3: body('Third', 30),
    });
    const parsed = parseLocalStore(raw, null);
    expect(Object.keys(parsed.boards)).toEqual(['b2', 'b1', 'b3']);
    expect([...entriesFromLocal(parsed).keys()]).toEqual(['b2', 'b1', 'b3']);
    const r = await checkLocal({ boards: raw });
    expect(r).toEqual({ currentId: 'b1', created: false });
  });

  it('numeric-looking ids come first, in numeric order (object key order)', async () => {
    const raw = store({ z: body('Z', 1), '10': body('Ten', 2), '2': body('Two', 3) });
    expect([...entriesFromLocal(parseLocalStore(raw, null)).keys()]).toEqual(['2', '10', 'z']);
    await checkLocal({ boards: raw });
  });

  it('keeps top-level keys it does not know (v1 writes the whole object back)', async () => {
    const raw = store({ a: body('A', 1) }, { theme: 'dark', n: 3 });
    const parsed = parseLocalStore(raw, null) as unknown as Record<string, unknown>;
    expect(parsed.theme).toBe('dark');
    expect(parsed.n).toBe(3);
    await checkLocal({ boards: raw });
  });

  it('an empty boards object is a valid store: no migration even with an old board', async () => {
    const old = legacy([card('o1')]);
    const parsed = parseLocalStore(store({}), old);
    expectShape(parsed, { boards: {} });
    const r = await checkLocal({ boards: store({}), legacy: old });
    expect(r).toMatchObject({ created: true });
  });

  it('a boards array is accepted: ids are the indexes', async () => {
    const raw = store([body('Zero', 5), null, body('Two', 1)]);
    const parsed = parseLocalStore(raw, null);
    expect(Array.isArray(parsed.boards)).toBe(true);
    const entries = entriesFromLocal(parsed);
    expect([...entries.keys()]).toEqual(['0', '1', '2']);
    expectShape(entries.get('1')?.data, {});
    await checkLocal({ boards: raw });
    await checkLocal({ boards: store([]) });
  });

  it('falsy and non-object board bodies', async () => {
    const raw = store({
      n: null,
      z: 0,
      e: '',
      f: false,
      five: 5,
      s: 'str',
      t: true,
      arr: [],
      obj: { name: '  Named  ', createdAt: '9' },
    });
    const entries = entriesFromLocal(parseLocalStore(raw, null));
    // A falsy body is replaced by an empty one; the rest stay as stored.
    for (const id of ['n', 'z', 'e', 'f']) {
      expectShape(entries.get(id), {
        id,
        name: 'Untitled board',
        createdAt: 0,
        data: {},
        unsaved: false,
      });
    }
    expect(entries.get('five')?.data).toBe(5);
    expect(entries.get('s')?.data).toBe('str');
    expect(entries.get('t')?.data).toBe(true);
    expect(entries.get('obj')).toMatchObject({ name: 'Named', createdAt: 9 });
    await checkLocal({ boards: raw });
  });

  it('an entry shares the stored body with the store', () => {
    const parsed = parseLocalStore(store({ a: body('A', 1) }), null);
    const entries = entriesFromLocal(parsed);
    expect(entries.get('a')?.data).toBe(parsed.boards.a);
  });

  it('a board id that is an Object.prototype member, or __proto__', async () => {
    const raw =
      '{"boards":{"toString":{"name":"T","createdAt":1},"__proto__":{"name":"P","createdAt":2}}}';
    const entries = entriesFromLocal(parseLocalStore(raw, null));
    expect([...entries.keys()]).toEqual(['toString', '__proto__']);
    expect(entries.get('__proto__')?.name).toBe('P');
    await checkLocal({ boards: raw });
  });

  it('boards with equal createdAt: the name breaks the tie, then the oldest opens', async () => {
    const raw = store({ z: body('Zed', 5), a: body('Beta', 5), m: body('Alpha', 5) });
    const r = await checkLocal({ boards: raw });
    expect(r).toEqual({ currentId: 'm', created: false });
  });
});

describe('storage that is not a usable store is replaced by an empty one', () => {
  const BAD: [string, string][] = [
    ['an empty string', ''],
    ['"null"', 'null'],
    ['not JSON', 'not json {'],
    ['truncated JSON', '{"boards":{"a":'],
    ['"false"', 'false'],
    ['"0"', '0'],
    ['a number', '5'],
    ['a string', '"x"'],
    ['true', 'true'],
    ['an array', '[]'],
    ['an object without boards', '{}'],
    ['boards as a number', '{"boards":5}'],
    ['boards as a string', '{"boards":"x"}'],
    ['boards as true', '{"boards":true}'],
    ['boards as false', '{"boards":false}'],
    ['boards as 0', '{"boards":0}'],
    ['a string with a boards-like property', '"boards"'],
  ];
  it.each(BAD)('%s', async (_label, raw) => {
    expectShape(parseLocalStore(raw, null), { boards: {} });
    const r = await checkLocal({ boards: raw });
    expect(r).toMatchObject({ created: true });
  });

  it.each(BAD)('%s, with an old board to migrate', async (_label, raw) => {
    const old = legacy([card('o1')]);
    const parsed = parseLocalStore(raw, old);
    expect(Object.keys(parsed.boards)).toEqual(['main']);
    await checkLocal({ boards: raw, legacy: old });
  });
});

describe('migration of the old single-board key (tether-board-v1)', () => {
  const oldCards = [card('o1', 10, 20), card('o2', 30, 40, { num: 2 })];

  it('one or more cards: becomes the board "main", named "My board", createdAt 0', async () => {
    const raw = legacy(oldCards, { name: 'ignored', createdAt: 99, links: [] });
    const parsed = parseLocalStore(null, raw);
    expect(Object.keys(parsed.boards)).toEqual(['main']);
    const main = parsed.boards.main as Record<string, unknown>;
    expect(Object.keys(main).slice(0, 2)).toEqual(['name', 'createdAt']);
    expect(main.name).toBe('My board');
    expect(main.createdAt).toBe(0);
    const entries = entriesFromLocal(parsed);
    expect(entries.get('main')).toMatchObject({ id: 'main', name: 'My board', createdAt: 0 });
    const r = await checkLocal({ boards: null, legacy: raw });
    expect(r).toEqual({ currentId: 'main', created: false });
  });

  it('cleans the old body like any other', async () => {
    const raw = JSON.stringify({
      cards: [
        { id: 'k1', x: '5', y: 'x', title: 7 },
        { x: 1 },
        null,
        { id: 'k2', x: 10, y: 10, w: 9999, tags: 'no' },
      ],
      links: [{ id: 'l1', a: 'k1', b: 'k2', dir: 'weird' }],
    });
    const parsed = parseLocalStore(null, raw);
    const main = parsed.boards.main as { cards: unknown[]; links: unknown[] };
    expect(main.cards).toHaveLength(2);
    expect(main.links).toHaveLength(1);
    await checkLocal({ legacy: raw });
  });

  it('a single card is enough, even an unusable one (the length is what counts)', async () => {
    const raw = legacy([5]);
    const parsed = parseLocalStore(null, raw);
    expect(Object.keys(parsed.boards)).toEqual(['main']);
    expect((parsed.boards.main as { cards: unknown[] }).cards).toEqual([]);
    await checkLocal({ legacy: raw });
  });

  it.each([
    ['no cards', legacy([])],
    ['cards is not an array', legacy('x')],
    ['cards is an object', legacy({ 0: card('o1') })],
    ['cards is null', legacy(null)],
    ['no cards key', '{"seq":3}'],
    ['not JSON', 'oops'],
    ['an empty string', ''],
    ['"null"', 'null'],
    ['an array', '[]'],
    ['a number', '5'],
    ['a string', '"x"'],
  ])('is not migrated when %s', async (_label, raw) => {
    expectShape(parseLocalStore(null, raw), { boards: {} });
    const r = await checkLocal({ legacy: raw });
    expect(r).toMatchObject({ created: true });
  });

  it('is not written until the next save', async () => {
    const raw = legacy(oldCards);
    const booted = await bootLocal({ legacy: raw });
    if (booted.threw !== undefined) throw new Error('v1 should boot');
    const { v1 } = booted;
    try {
      const ls = v1.window.localStorage;
      expect(ls.getItem(LOCAL_KEY)).toBeNull();
      expect(ls.getItem(OLD_LOCAL_KEY)).toBe(raw);
      // A save with nothing changed writes nothing either (the body equals lastSavedJson).
      v1.fn.scheduleSave();
      await v1.advance(600);
      expect(ls.getItem(LOCAL_KEY)).toBeNull();
      // The next real save writes the store, with the migrated board in it.
      const cards = (v1.get('state') as { cards: { title: string }[] }).cards;
      (cards[0] as { title: string }).title = 'edited';
      v1.fn.scheduleSave();
      await v1.advance(600);
      const written = ls.getItem(LOCAL_KEY);
      expect(written).not.toBeNull();
      const writtenBoards = (JSON.parse(written as string) as { boards: Record<string, unknown> })
        .boards;
      expect(Object.keys(writtenBoards)).toEqual(['main']);
      const expectedMain = structuredClone(parseLocalStore(null, raw).boards.main) as {
        cards: { title: string }[];
      };
      (expectedMain.cards[0] as { title: string }).title = 'edited';
      expect(JSON.stringify(writtenBoards.main)).toBe(JSON.stringify(expectedMain));
      // The old key is never touched.
      expect(ls.getItem(OLD_LOCAL_KEY)).toBe(raw);
    } finally {
      await v1.close();
    }
  });

  it('is not repeated once a store exists', async () => {
    const stored = store({ a: body('A', 1) });
    const parsed = parseLocalStore(stored, legacy(oldCards));
    expect(Object.keys(parsed.boards)).toEqual(['a']);
    await checkLocal({ boards: stored, legacy: legacy(oldCards) });
  });
});

describe('bug 9: {"boards": null} crashes boot', () => {
  it('v1 throws a TypeError while booting, and so does the module', async () => {
    const raw = store(null);
    // An old board to migrate does not help: null passes v1's check.
    for (const old of [null, legacy([card('o1')])]) {
      const r = await checkLocal({ boards: raw, legacy: old });
      expect(r).toEqual({ threw: 'TypeError' });
    }
    // However the module splits the work, reading the board list throws as v1 does.
    expect(comparable(outcome(() => localModel(raw, null)))).toBe('threw TypeError');
    expect(comparable(outcome(() => localModel(raw, legacy([card('o1')]))))).toBe(
      'threw TypeError',
    );
  });

  it('is only null: other non-object boards are replaced, not thrown on', () => {
    for (const bad of ['false', '0', '""', '5', '"x"', 'true']) {
      const out = outcome(() => localModel(`{"boards":${bad}}`, null));
      expect('ok' in out, bad).toBe(true);
    }
  });
});

describe('which board opens', () => {
  const two = store({ a: body('Alpha', 10), b: body('Beta', 20) });

  it('the board in the hash wins over the last board', async () => {
    expect(await checkLocal({ boards: two, hash: '#b-b', last: 'a' })).toEqual({
      currentId: 'b',
      created: false,
    });
  });

  it('a hash naming a missing board falls back to the last board', async () => {
    expect(await checkLocal({ boards: two, hash: '#b-gone', last: 'b' })).toEqual({
      currentId: 'b',
      created: false,
    });
  });

  it('a last board that is missing falls back to the oldest', async () => {
    expect(await checkLocal({ boards: two, last: 'gone' })).toEqual({
      currentId: 'a',
      created: false,
    });
  });

  it('no boards: the hash and the last board are ignored and a board is created', async () => {
    const r = await checkLocal({ hash: '#b-a', last: 'a' });
    expect(r).toMatchObject({ created: true });
  });

  it('the migrated board can be reached through the hash or the last board', async () => {
    const old = legacy([card('o1')]);
    expect(await checkLocal({ legacy: old, hash: '#b-main' })).toMatchObject({
      currentId: 'main',
    });
    expect(await checkLocal({ legacy: old, last: 'main' })).toMatchObject({ currentId: 'main' });
    expect(await checkLocal({ legacy: old, last: 'other' })).toMatchObject({ currentId: 'main' });
  });
});

describe('the functions on their own', () => {
  it('parseLocalStore makes a new object every call and never reads past its two arguments', () => {
    const raw = store({ a: body('A', 1) });
    const one = parseLocalStore(raw, null);
    const two = parseLocalStore(raw, null);
    expect(one).not.toBe(two);
    expect(one.boards).not.toBe(two.boards);
    expect(shape(one)).toBe(shape(two));
    expect(shape(parseLocalStore(null, null))).toBe('{"boards":{}}');
    expect(parseLocalStore(null, null)).not.toBe(parseLocalStore(null, null));
  });

  it('entriesFromLocal does not change the store, and returns a new Map each time', () => {
    const parsed = parseLocalStore(store({ a: null, b: body('B', 2) }), null);
    const before = shape(parsed);
    const m1 = entriesFromLocal(parsed);
    const m2 = entriesFromLocal(parsed);
    expect(m1).not.toBe(m2);
    expect(shape(parsed)).toBe(before);
    // A falsy body is replaced in the entry, not in the store.
    expect(parsed.boards.a).toBeNull();
  });
});

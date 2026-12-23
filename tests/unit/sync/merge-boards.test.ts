// mergeBoards (docs/specs/merge.md section 1, workflow-map row 10): the
// three-way merge of whole board bodies. base = what the board was saved as when
// a remote body was parked, local = what is on screen, remote = the parked body.
// Every rule is stated with hand-picked cases (both `prefer` values where the
// outcome can differ) and with seeded generated boards.
//
// The file is not called merge.test.ts: that name is taken by the tests of
// entryFromDoc and mergeSnapshot.
import { describe, expect, it } from 'vitest';
import { clean } from '../../../src/schema/clean';
import type { BoardDoc, Card, Frame, Lane, Link, Pin, Tag } from '../../../src/schema/types';
import { mergeBoards } from '../../../src/sync/merge';
import type { Prefer } from '../../../src/sync/merge';
import { deepFreeze, makeRng } from '../shared/common';
import type { Rng } from '../shared/common';

type Raw = Record<string, unknown>;
const PREFERS: readonly Prefer[] = ['local', 'remote'];
/** The value the preferred side has. */
const win = <T>(p: Prefer, l: T, r: T): T => (p === 'local' ? l : r);
const other = (p: Prefer): Prefer => (p === 'local' ? 'remote' : 'local');

// ---------------------------------------------------------------------------
// Builders. Plain literals, not clean(): the merge is key-agnostic, and a test
// states exactly the keys it means.

const numOf = (id: string): number => Number(id.replace(/\D/g, '')) || 1;

const card = (id: string, over: Raw = {}): Card =>
  ({
    id,
    x: 0,
    y: 0,
    title: id.toUpperCase(),
    desc: '',
    done: false,
    tags: [],
    num: numOf(id),
    ...over,
  }) as Card;
const tag = (id: string, label: string, over: Raw = {}): Tag =>
  ({ id, prop: 'custom', label, color: '#387dc9', ...over }) as Tag;
const pin = (id: string, n: number, over: Raw = {}): Pin =>
  ({ id, n, x: 0.5, y: 0.5, note: '', ...over }) as Pin;
/** An image card; `marks` are its pins. */
const imageCard = (id: string, marks: Pin[], over: Raw = {}): Card =>
  card(id, {
    image: { asset: 'img-' + id, w: 100, h: 80 },
    marks,
    mseq: Math.max(0, ...marks.map((m) => m.n)),
    ...over,
  });
const frame = (id: string, cards: string[] = [], over: Raw = {}): Frame =>
  ({ id, title: 'F', x: 0, y: 0, w: 320, h: 180, cards, ...over }) as Frame;
const link = (id: string, a: string, b: string, over: Raw = {}): Link =>
  ({ id, a, b, dir: 'forward', ...over }) as Link;
const lane = (id: string, at: number, over: Raw = {}): Lane =>
  ({ id, title: 'Lane ' + id, at, ...over }) as Lane;

/** A body. `seq` defaults to the highest card number, like a saved board. */
function doc(over: Raw = {}): BoardDoc {
  const cards = (over.cards ?? []) as Card[];
  return {
    name: 'Plan',
    createdAt: 1000,
    cards,
    seq: Math.max(0, ...cards.map((c) => c.num)),
    frames: [],
    links: [],
    ...over,
  } as BoardDoc;
}

/**
 * mergeBoards with every input deep-frozen (a module that mutates one throws a
 * TypeError). Whatever the result, clean() of it must be stable: the caller
 * runs clean() on it and saves that.
 */
function run(base: BoardDoc | null, local: BoardDoc, remote: BoardDoc, prefer: Prefer): BoardDoc {
  if (base) deepFreeze(base);
  deepFreeze(local);
  deepFreeze(remote);
  const result = mergeBoards(base, local, remote, prefer);
  const once = clean(result);
  expect(clean(once)).toEqual(once);
  return result;
}

const listOf = (d: BoardDoc, name: string): Raw[] => ((d as unknown as Raw)[name] ?? []) as Raw[];
const idsOf = (d: BoardDoc, name: string): unknown[] => listOf(d, name).map((e) => e.id);
const get = (d: BoardDoc, name: string, id: string): Raw | undefined =>
  listOf(d, name).find((e) => e.id === id);
const cardOf = (d: BoardDoc, id: string): Card => {
  const c = d.cards.find((x) => x.id === id);
  if (!c) throw new Error(`no card ${id}`);
  return c;
};

// ---------------------------------------------------------------------------
// Rule 1: pick(b, l, r), seen on the top-level name and on single card keys.

describe('rule 1: one value, three ways (pick)', () => {
  const named = (name: string): BoardDoc => doc({ name });

  it.each(PREFERS)('only the remote side changed: its value (prefer %s)', (p) => {
    expect(run(named('A'), named('A'), named('B'), p).name).toBe('B');
  });

  it.each(PREFERS)('only the local side changed: its value (prefer %s)', (p) => {
    expect(run(named('A'), named('C'), named('A'), p).name).toBe('C');
  });

  it.each(PREFERS)('both changed to the same value: that value (prefer %s)', (p) => {
    expect(run(named('A'), named('D'), named('D'), p).name).toBe('D');
  });

  it.each(PREFERS)('both changed differently: the preferred side (prefer %s)', (p) => {
    expect(run(named('A'), named('L'), named('R'), p).name).toBe(win(p, 'L', 'R'));
  });

  it.each(PREFERS)('nobody changed it: the value (prefer %s)', (p) => {
    expect(run(named('A'), named('A'), named('A'), p).name).toBe('A');
  });

  it.each(PREFERS)('base null: differing values go to the preferred side (prefer %s)', (p) => {
    expect(run(null, named('L'), named('R'), p).name).toBe(win(p, 'L', 'R'));
  });

  it.each(PREFERS)('base null: equal values stay (prefer %s)', (p) => {
    expect(run(null, named('S'), named('S'), p).name).toBe('S');
  });

  it.each(PREFERS)('an undefined result leaves the key out (prefer %s)', (p) => {
    // The local side removed `status`; the remote side did not touch it.
    const base = doc({ cards: [card('c1', { status: 'focus' })] });
    const local = doc({ cards: [card('c1')] });
    const remote = doc({ cards: [card('c1', { status: 'focus' })] });
    const c = cardOf(run(base, local, remote, p), 'c1');
    expect('status' in c).toBe(false);
    expect(Object.keys(c)).not.toContain('status');
  });

  it.each(PREFERS)('a key absent everywhere stays absent (prefer %s)', (p) => {
    const same = (): BoardDoc => doc({ cards: [card('c1')], frames: [frame('f1', ['c1'])] });
    const r = run(same(), same(), same(), p);
    const c = cardOf(r, 'c1');
    for (const k of ['w', 'h', 'status', 'image', 'marks', 'mseq']) expect(k in c).toBe(false);
    expect('status' in (r.frames[0] as Frame)).toBe(false);
    expect('laneDir' in r).toBe(false);
  });

  it.each(PREFERS)('a key one side added: kept when the other side did not touch it (%s)', (p) => {
    const base = doc({ cards: [card('c1')] });
    const local = doc({ cards: [card('c1', { w: 250 })] });
    const remote = doc({ cards: [card('c1', { title: 'Edited' })] });
    const c = cardOf(run(base, local, remote, p), 'c1');
    expect(c.w).toBe(250);
    expect(c.title).toBe('Edited');
  });
});

describe('"same" is deep equality that ignores key order, and a missing key is undefined', () => {
  const base = (): BoardDoc => doc({ cards: [card('c1', { image: { asset: 'a', w: 1, h: 2 } })] });

  it.each(PREFERS)('a nested object with keys in another order is unchanged (prefer %s)', (p) => {
    // local = base with the image keys reordered; remote really changed it.
    const local = doc({ cards: [card('c1', { image: { h: 2, w: 1, asset: 'a' } })] });
    const remote = doc({ cards: [card('c1', { image: { asset: 'b', w: 1, h: 2 } })] });
    // If the reorder counted as an edit, prefer 'local' would keep asset 'a'.
    expect(cardOf(run(base(), local, remote, p), 'c1').image).toEqual({ asset: 'b', w: 1, h: 2 });
    // And the same with the sides swapped.
    expect(cardOf(run(base(), remote, local, p), 'c1').image).toEqual({ asset: 'b', w: 1, h: 2 });
  });

  it.each(PREFERS)('a card with its keys in another order is unchanged (prefer %s)', (p) => {
    const b = doc({ cards: [card('c1'), card('c2')] });
    // The remote side holds c1 with every key reversed: still the base card.
    const reversed = Object.fromEntries(Object.entries(card('c1')).reverse());
    const remote = doc({ cards: [reversed, card('c2')] });
    // The local side deleted c1. Unchanged on the other side: gone, whoever is preferred.
    const local = doc({ cards: [card('c2')] });
    expect(idsOf(run(b, local, remote, p), 'cards')).toEqual(['c2']);
    // And the local side edited c2 while the remote kept it: no conflict either.
    const local2 = doc({ cards: [card('c1'), card('c2', { title: 'Mine' })] });
    const r2 = run(b, local2, remote, p);
    expect(cardOf(r2, 'c2').title).toBe('Mine');
  });

  it.each(PREFERS)('an explicit undefined equals a missing key (prefer %s)', (p) => {
    const b = doc({ cards: [card('c1')] });
    const local = doc({ cards: [card('c1', { w: undefined })] });
    const remote = doc({ cards: [card('c1', { w: 300 })] });
    expect(cardOf(run(b, local, remote, p), 'c1').w).toBe(300);
    expect(cardOf(run(b, remote, local, p), 'c1').w).toBe(300);
  });

  it.each(PREFERS)('a nested array is compared in order (prefer %s)', (p) => {
    const b = doc({ cards: [card('c1', { extra: [1, 2] })] });
    const local = doc({ cards: [card('c1', { extra: [2, 1] })] });
    const remote = doc({ cards: [card('c1', { extra: [1, 2, 3] })] });
    // Both changed it, differently: the preferred side's.
    const c = run(b, local, remote, p).cards[0] as unknown as Raw;
    expect(c.extra).toEqual(win(p, [2, 1], [1, 2, 3]));
  });
});

// ---------------------------------------------------------------------------
// Rule 2: top level.

describe('rule 2: the top level', () => {
  it.each(PREFERS)('createdAt is picked (prefer %s)', (p) => {
    const base = doc({ createdAt: 10 });
    expect(run(base, doc({ createdAt: 10 }), doc({ createdAt: 20 }), p).createdAt).toBe(20);
    expect(run(base, doc({ createdAt: 30 }), doc({ createdAt: 10 }), p).createdAt).toBe(30);
    expect(run(base, doc({ createdAt: 30 }), doc({ createdAt: 20 }), p).createdAt).toBe(
      win(p, 30, 20),
    );
  });

  describe('laneDir is picked', () => {
    const lanes = [lane('L1', 100)];
    const withDir = (laneDir?: string): BoardDoc => doc({ lanes, ...(laneDir ? { laneDir } : {}) });

    it.each(PREFERS)('one side turned the lanes down (prefer %s)', (p) => {
      const base = withDir('across');
      expect(run(base, withDir('across'), withDir('down'), p).laneDir).toBe('down');
      expect(run(base, withDir('down'), withDir('across'), p).laneDir).toBe('down');
    });

    it.each(PREFERS)('both changed it: the preferred side (prefer %s)', (p) => {
      const base = withDir('across');
      const r = run(base, withDir('down'), withDir(undefined), p);
      expect(r.laneDir).toBe(win(p, 'down', undefined));
      expect('laneDir' in r).toBe(p === 'local');
    });

    it.each(PREFERS)('lanes appear on one side only (prefer %s)', (p) => {
      const base = doc();
      const remote = doc({ lanes, laneDir: 'down' });
      const r = run(base, doc(), remote, p);
      expect(r.laneDir).toBe('down');
      expect(idsOf(r, 'lanes')).toEqual(['L1']);
    });
  });

  describe('seq is the larger of local and remote', () => {
    it.each(PREFERS)('remote larger (prefer %s)', (p) => {
      expect(run(doc({ seq: 3 }), doc({ seq: 5 }), doc({ seq: 9 }), p).seq).toBe(9);
    });
    it.each(PREFERS)('local larger (prefer %s)', (p) => {
      expect(run(doc({ seq: 3 }), doc({ seq: 9 }), doc({ seq: 5 }), p).seq).toBe(9);
    });
    it.each(PREFERS)('base is ignored, even when it is larger (prefer %s)', (p) => {
      expect(run(doc({ seq: 20 }), doc({ seq: 5 }), doc({ seq: 9 }), p).seq).toBe(9);
    });
    it.each(PREFERS)('base null (prefer %s)', (p) => {
      expect(run(null, doc({ seq: 4 }), doc({ seq: 2 }), p).seq).toBe(4);
    });
    it.each(PREFERS)('equal (prefer %s)', (p) => {
      expect(run(doc({ seq: 1 }), doc({ seq: 6 }), doc({ seq: 6 }), p).seq).toBe(6);
    });
  });

  it.each(PREFERS)('a missing list is [] (prefer %s)', (p) => {
    const bare = (d: BoardDoc, ...drop: string[]): BoardDoc => {
      const o = { ...d } as unknown as Raw;
      for (const k of drop) delete o[k];
      return o as unknown as BoardDoc;
    };
    const full = doc({
      cards: [card('c1'), card('c2')],
      frames: [frame('f1', ['c1'])],
      links: [link('l1', 'c1', 'c2')],
      lanes: [lane('L1', 100)],
    });
    // Remote has no lists at all: it deleted what base had, and local did not touch it.
    const remote = bare(doc(), 'cards', 'links', 'frames', 'lanes');
    const r = run(full, full, remote, p);
    expect(r.cards).toEqual([]);
    expect(r.frames).toEqual([]);
    expect(r.links).toEqual([]);
    expect(listOf(r, 'lanes')).toEqual([]);
    // The same for a local body without lists, and for a base without lists.
    const r2 = run(full, remote, full, p);
    expect(r2.cards).toEqual([]);
    const r3 = run(bare(doc(), 'lanes'), full, bare(doc(), 'lanes', 'cards', 'frames', 'links'), p);
    expect(idsOf(r3, 'cards')).toEqual(['c1', 'c2']);
    expect(idsOf(r3, 'frames')).toEqual(['f1']);
    expect(idsOf(r3, 'links')).toEqual(['l1']);
    expect(idsOf(r3, 'lanes')).toEqual(['L1']);
    expect(Array.isArray(r3.cards)).toBe(true);
  });

  it.each(PREFERS)('a card marked contributed on either side stays marked (prefer %s)', (p) => {
    const plain = doc({ cards: [card('c1'), card('c2')] });
    const marked = doc({ cards: [card('c1', { contributed: true }), card('c2')] });
    // The other side dropped the mark (an agent rebuilt the board), or never had it.
    for (const [b, l, r] of [
      [marked, marked, plain],
      [marked, plain, marked],
      [null, marked, plain],
      [null, plain, marked],
      [plain, plain, marked],
    ] as const) {
      const res = run(b, l, r, p);
      expect(res.cards.map((c) => c.contributed)).toEqual([true, undefined]);
    }
  });

  it.each(PREFERS)('other top-level keys are dropped (prefer %s)', (p) => {
    const l = doc({ extra: 1, views: { x: 1 } });
    const r = doc({ extra: 2, other: true });
    const b = doc({ extra: 0 });
    const res = run(b, l, r, p) as unknown as Raw;
    for (const k of ['extra', 'views', 'other']) expect(k in res).toBe(false);
    expect(Object.keys(res).sort()).toEqual(
      [
        'cards',
        'createdAt',
        'frames',
        'links',
        'name',
        'seq',
        ...('lanes' in res ? ['lanes'] : []),
      ].sort(),
    );
  });
});

// ---------------------------------------------------------------------------
// Rule 3: the keyed merge, over each list that has one.

interface Kind {
  list: 'cards' | 'links' | 'frames' | 'lanes';
  make: (id: string, over?: Raw) => Raw;
  /** Two keys the sides edit independently, each with [base, local, remote] values. */
  k1: [string, unknown, unknown, unknown];
  k2: [string, unknown, unknown, unknown];
  /** An optional key and two values for it. */
  opt: [string, unknown, unknown];
}
const KINDS: readonly Kind[] = [
  {
    list: 'cards',
    make: (id, over = {}) => ({ ...card(id), title: 'T', ...over }),
    k1: ['x', 0, 10, 20],
    k2: ['title', 'T', 'TL', 'TR'],
    opt: ['w', 200, 300],
  },
  {
    list: 'links',
    make: (id, over = {}) => ({ ...link(id, 'c1', 'c2'), label: 'a', ...over }),
    k1: ['dir', 'forward', 'both', 'none'],
    k2: ['label', 'a', 'b', 'c'],
    opt: ['as', 'top', 'left'],
  },
  {
    list: 'frames',
    make: (id, over = {}) => ({ ...frame(id), title: 'T', ...over }),
    k1: ['x', 0, 10, 20],
    k2: ['title', 'T', 'TL', 'TR'],
    opt: ['status', 'focus', 'dropped'],
  },
  {
    list: 'lanes',
    make: (id, over = {}) => ({ ...lane(id, 100), title: 'T', ...over }),
    k1: ['at', 100, 150, 200],
    k2: ['title', 'T', 'TL', 'TR'],
    opt: ['side', 1, -1],
  },
];

describe.each(KINDS)('rule 3: keyed merge of $list', (kind) => {
  const { list, make } = kind;
  const [key1, , l1, r1] = kind.k1;
  const [key2, b2, l2, r2] = kind.k2;
  const [optKey, optA, optB] = kind.opt;
  const d = (...items: Raw[]): BoardDoc => doc({ [list]: items });
  const el = (r: BoardDoc, id: string): Raw | undefined => get(r, list, id);

  it.each(PREFERS)('both edited different keys of one element: both edits stay (%s)', (p) => {
    const base = d(make('k1'), make('k2'));
    const local = d(make('k1', { [key1]: l1 }), make('k2'));
    const remote = d(make('k1', { [key2]: r2 }), make('k2'));
    const r = run(base, local, remote, p);
    expect(el(r, 'k1')).toEqual(make('k1', { [key1]: l1, [key2]: r2 }));
    expect(el(r, 'k2')).toEqual(make('k2'));
    expect(idsOf(r, list)).toEqual(['k1', 'k2']);
  });

  it.each(PREFERS)('both edited different elements: both edits stay (%s)', (p) => {
    const base = d(make('k1'), make('k2'));
    const local = d(make('k1', { [key1]: l1 }), make('k2'));
    const remote = d(make('k1'), make('k2', { [key1]: r1 }));
    const r = run(base, local, remote, p);
    expect(el(r, 'k1')?.[key1]).toBe(l1);
    expect(el(r, 'k2')?.[key1]).toBe(r1);
  });

  it.each(PREFERS)('both edited the same key differently: the preferred side (%s)', (p) => {
    const base = d(make('k1'));
    const r = run(base, d(make('k1', { [key1]: l1 })), d(make('k1', { [key1]: r1 })), p);
    expect(el(r, 'k1')?.[key1]).toBe(win(p, l1, r1));
  });

  it.each(PREFERS)('both edited the same key to the same value: that value (%s)', (p) => {
    const base = d(make('k1'));
    const r = run(base, d(make('k1', { [key2]: l2 })), d(make('k1', { [key2]: l2 })), p);
    expect(el(r, 'k1')?.[key2]).toBe(l2);
  });

  it.each(PREFERS)('one side edited, the other did not: the edit (%s)', (p) => {
    const base = d(make('k1'));
    expect(el(run(base, d(make('k1', { [key2]: l2 })), d(make('k1')), p), 'k1')?.[key2]).toBe(l2);
    expect(el(run(base, d(make('k1')), d(make('k1', { [key2]: r2 })), p), 'k1')?.[key2]).toBe(r2);
  });

  it.each(PREFERS)('nobody edited: the element as it is (%s)', (p) => {
    const same = (): BoardDoc => d(make('k1'), make('k2'));
    expect(listOf(run(same(), same(), same(), p), list)).toEqual([make('k1'), make('k2')]);
  });

  describe('a key added or removed', () => {
    it.each(PREFERS)('added on one side, another key edited on the other (%s)', (p) => {
      const base = d(make('k1'));
      const local = d(make('k1', { [optKey]: optA }));
      const remote = d(make('k1', { [key2]: r2 }));
      expect(el(run(base, local, remote, p), 'k1')).toEqual(
        make('k1', { [optKey]: optA, [key2]: r2 }),
      );
      expect(el(run(base, remote, local, p), 'k1')).toEqual(
        make('k1', { [optKey]: optA, [key2]: r2 }),
      );
    });

    it.each(PREFERS)('removed on one side, another key edited on the other (%s)', (p) => {
      const base = d(make('k1', { [optKey]: optA }));
      const local = d(make('k1'));
      const remote = d(make('k1', { [optKey]: optA, [key2]: r2 }));
      const r = run(base, local, remote, p);
      expect(optKey in (el(r, 'k1') as Raw)).toBe(false);
      expect(el(r, 'k1')?.[key2]).toBe(r2);
      const r2b = run(base, remote, local, p);
      expect(optKey in (el(r2b, 'k1') as Raw)).toBe(false);
    });

    it.each(PREFERS)('added on both sides with different values: the preferred side (%s)', (p) => {
      const base = d(make('k1'));
      const r = run(base, d(make('k1', { [optKey]: optA })), d(make('k1', { [optKey]: optB })), p);
      expect(el(r, 'k1')?.[optKey]).toBe(win(p, optA, optB));
    });

    it.each(PREFERS)('removed on one side, changed on the other: the changed value (%s)', (p) => {
      const base = d(make('k1', { [optKey]: optA }));
      const r = run(base, d(make('k1')), d(make('k1', { [optKey]: optB })), p);
      expect(el(r, 'k1')?.[optKey]).toBe(win(p, undefined, optB));
      expect(optKey in (el(r, 'k1') as Raw)).toBe(p === 'remote');
    });
  });

  describe('a whole element added or removed', () => {
    it.each(PREFERS)('deleted on one side, unchanged on the other: gone (%s)', (p) => {
      const base = d(make('k1'), make('k2'));
      expect(idsOf(run(base, d(make('k1')), base, p), list)).toEqual(['k1']);
      expect(idsOf(run(base, base, d(make('k2')), p), list)).toEqual(['k2']);
    });

    // The spec's choice: the preferred side decides both ways.
    it.each(PREFERS)('deleted locally, edited remotely: the preferred side decides (%s)', (p) => {
      const base = d(make('k1'), make('k2'));
      const local = d(make('k2'));
      const remote = d(make('k1', { [key1]: r1 }), make('k2'));
      const r = run(base, local, remote, p);
      if (p === 'local') expect(idsOf(r, list)).toEqual(['k2']);
      else {
        expect(idsOf(r, list)).toEqual(['k1', 'k2']);
        // Kept as the editing side has it.
        expect(el(r, 'k1')).toEqual(make('k1', { [key1]: r1 }));
      }
    });

    it.each(PREFERS)('deleted remotely, edited locally: the preferred side decides (%s)', (p) => {
      const base = d(make('k1'), make('k2'));
      const local = d(make('k1', { [key1]: l1, [key2]: l2 }), make('k2'));
      const remote = d(make('k2'));
      const r = run(base, local, remote, p);
      if (p === 'remote') expect(idsOf(r, list)).toEqual(['k2']);
      else {
        expect(idsOf(r, list)).toEqual(['k1', 'k2']);
        expect(el(r, 'k1')).toEqual(make('k1', { [key1]: l1, [key2]: l2 }));
      }
    });

    it.each(PREFERS)('deleted on both sides: gone (%s)', (p) => {
      const base = d(make('k1'), make('k2'));
      expect(idsOf(run(base, d(make('k2')), d(make('k2')), p), list)).toEqual(['k2']);
      expect(idsOf(run(base, d(), d(), p), list)).toEqual([]);
    });

    it.each(PREFERS)('added on the local side only: kept as it is (%s)', (p) => {
      const base = d(make('k1'));
      const added = make('k9', { [key1]: l1 });
      const r = run(base, d(make('k1'), added), d(make('k1')), p);
      expect(idsOf(r, list)).toEqual(['k1', 'k9']);
      expect(el(r, 'k9')).toEqual(added);
    });

    it.each(PREFERS)('added on the remote side only: kept as it is (%s)', (p) => {
      const base = d(make('k1'));
      const added = make('k9', { [key1]: r1 });
      const r = run(base, d(make('k1')), d(make('k1'), added), p);
      expect(idsOf(r, list)).toEqual(['k1', 'k9']);
      expect(el(r, 'k9')).toEqual(added);
    });

    it.each(PREFERS)('added on both sides with different ids: both kept (%s)', (p) => {
      const base = d(make('k1'));
      const r = run(base, d(make('k1'), make('k8')), d(make('k1'), make('k9')), p);
      expect([...idsOf(r, list)].sort()).toEqual(['k1', 'k8', 'k9']);
    });

    it.each(PREFERS)('added on both sides with the same id: merged key by key (%s)', (p) => {
      const base = d(make('k1'));
      // Same key, different values: the preferred side. Keys only one side has stay.
      const local = d(make('k1'), make('k9', { [key1]: l1, [key2]: 'same', [optKey]: optA }));
      const remote = d(make('k1'), make('k9', { [key1]: r1, [key2]: 'same' }));
      const r = run(base, local, remote, p);
      expect(idsOf(r, list).filter((i) => i === 'k9')).toHaveLength(1);
      expect(el(r, 'k9')).toEqual(
        make('k9', { [key1]: win(p, l1, r1), [key2]: 'same', [optKey]: optA }),
      );
    });

    it.each(PREFERS)('added on both sides, identical: one element (%s)', (p) => {
      const base = d(make('k1'));
      const r = run(base, d(make('k1'), make('k9')), d(make('k1'), make('k9')), p);
      expect(listOf(r, list)).toEqual([make('k1'), make('k9')]);
    });

    it.each(PREFERS)(
      'each side deleted one element and added another: the deletes and the adds all hold (%s)',
      (p) => {
        const base = d(make('k1'), make('k2'), make('k3'));
        const local = d(make('k1'), make('k3'), make('k8')); // deleted k2, added k8
        const remote = d(make('k2'), make('k3'), make('k9')); // deleted k1, added k9
        const r = run(base, local, remote, p);
        expect([...idsOf(r, list)].sort()).toEqual(['k3', 'k8', 'k9']);
      },
    );
  });

  describe('base null: nothing was saved yet', () => {
    it.each(PREFERS)('an element on one side only is kept, never deleted (%s)', (p) => {
      const r = run(null, d(make('k1'), make('k2')), d(make('k3')), p);
      expect([...idsOf(r, list)].sort()).toEqual(['k1', 'k2', 'k3']);
    });

    it.each(PREFERS)(
      'an element on both sides: differing keys go to the preferred side (%s)',
      (p) => {
        const local = d(make('k1', { [key1]: l1, [key2]: 'only-local' }));
        const remote = d(make('k1', { [key1]: r1 }));
        const r = run(null, local, remote, p);
        expect(el(r, 'k1')?.[key1]).toBe(win(p, l1, r1));
        // `make` gave both the same key2 base value; local overwrote it, remote has b2.
        expect(el(r, 'k1')?.[key2]).toBe(win(p, 'only-local', b2));
      },
    );

    it.each(PREFERS)('an identical element stays one element (%s)', (p) => {
      const r = run(null, d(make('k1')), d(make('k1')), p);
      expect(listOf(r, list)).toEqual([make('k1')]);
    });
  });

  describe('rule 5: order', () => {
    const mk = (...ids: string[]): BoardDoc => d(...ids.map((i) => make(i)));

    it.each(PREFERS)("the preferred side first, then the other side's extras (%s)", (p) => {
      const base = mk('k1', 'k2', 'k3');
      const local = mk('k3', 'k1', 'k2', 'k8');
      const remote = mk('k9', 'k1', 'k2', 'k3');
      const r = run(base, local, remote, p);
      expect(idsOf(r, list)).toEqual(
        p === 'local' ? ['k3', 'k1', 'k2', 'k8', 'k9'] : ['k9', 'k1', 'k2', 'k3', 'k8'],
      );
    });

    it.each(PREFERS)('deleted elements leave a gap, not a trace (%s)', (p) => {
      const base = mk('k1', 'k2', 'k3', 'k4');
      const local = mk('k4', 'k3', 'k1'); // deleted k2, reversed
      const remote = mk('k1', 'k2', 'k3'); // deleted k4
      const r = run(base, local, remote, p);
      expect(idsOf(r, list)).toEqual(p === 'local' ? ['k3', 'k1'] : ['k1', 'k3']);
    });

    it.each(PREFERS)('the same order on both sides stays (%s)', (p) => {
      const base = mk('k1', 'k2');
      const r = run(base, mk('k1', 'k2', 'k5'), mk('k1', 'k2', 'k6'), p);
      expect(idsOf(r, list)).toEqual(
        p === 'local' ? ['k1', 'k2', 'k5', 'k6'] : ['k1', 'k2', 'k6', 'k5'],
      );
    });

    it.each(PREFERS)('base null: the preferred order, then the extras (%s)', (p) => {
      const r = run(null, mk('k2', 'k1'), mk('k3', 'k1', 'k2'), p);
      expect(idsOf(r, list)).toEqual(p === 'local' ? ['k2', 'k1', 'k3'] : ['k3', 'k1', 'k2']);
    });

    it.each(PREFERS)("an element kept by the preferred side's edit sits in its order (%s)", (p) => {
      const base = mk('k1', 'k2', 'k3');
      // The other side deleted k2; the preferred side edited it and put it first.
      const edited = d(make('k2', { [key1]: win(p, l1, r1) }), make('k1'), make('k3'));
      const deleted = mk('k1', 'k3');
      const r = p === 'local' ? run(base, edited, deleted, p) : run(base, deleted, edited, p);
      expect(idsOf(r, list)).toEqual(['k2', 'k1', 'k3']);
    });
  });
});

// ---------------------------------------------------------------------------
// Rule 3, nested: a card's tags and marks use the keyed merge too.

describe('nested keyed merge: card tags', () => {
  const withTags = (...tags: Tag[]): BoardDoc => doc({ cards: [card('c1', { tags })] });
  const tagsOf = (r: BoardDoc): Tag[] => cardOf(r, 'c1').tags;

  it.each(PREFERS)('each side added a different tag: both stay (%s)', (p) => {
    const base = withTags(tag('t1', 'one'));
    const local = withTags(tag('t1', 'one'), tag('tl', 'mine'));
    const remote = withTags(tag('t1', 'one'), tag('tr', 'theirs'));
    expect(tagsOf(run(base, local, remote, p)).map((t) => t.id)).toEqual(
      p === 'local' ? ['t1', 'tl', 'tr'] : ['t1', 'tr', 'tl'],
    );
  });

  it.each(PREFERS)('edits to different tags, and to different keys of one tag (%s)', (p) => {
    const base = withTags(tag('t1', 'one'), tag('t2', 'two'));
    const local = withTags(tag('t1', 'one', { color: '#cf5148' }), tag('t2', 'two'));
    const remote = withTags(tag('t1', 'uno'), tag('t2', 'dos'));
    const t = tagsOf(run(base, local, remote, p));
    expect(t[0]).toEqual(tag('t1', 'uno', { color: '#cf5148' }));
    expect(t[1]).toEqual(tag('t2', 'dos'));
  });

  it.each(PREFERS)('the same tag relabelled on both sides: the preferred side (%s)', (p) => {
    const base = withTags(tag('t1', 'one'));
    const r = run(base, withTags(tag('t1', 'L')), withTags(tag('t1', 'R')), p);
    expect(tagsOf(r)).toEqual([tag('t1', win(p, 'L', 'R'))]);
  });

  it.each(PREFERS)('a tag removed on one side, untouched on the other: gone (%s)', (p) => {
    const base = withTags(tag('t1', 'one'), tag('t2', 'two'));
    const r = run(base, withTags(tag('t2', 'two')), base, p);
    expect(tagsOf(r).map((t) => t.id)).toEqual(['t2']);
    const r2 = run(base, base, withTags(tag('t1', 'one')), p);
    expect(tagsOf(r2).map((t) => t.id)).toEqual(['t1']);
  });

  it.each(PREFERS)(
    'a tag removed on one side, edited on the other: the preferred side (%s)',
    (p) => {
      const base = withTags(tag('t1', 'one'), tag('t2', 'two'));
      const removed = withTags(tag('t2', 'two'));
      const edited = withTags(tag('t1', 'ONE'), tag('t2', 'two'));
      // Removed locally, edited remotely.
      const a = tagsOf(run(base, removed, edited, p));
      expect(a.map((t) => t.label)).toEqual(p === 'local' ? ['two'] : ['ONE', 'two']);
      // Edited locally, removed remotely.
      const b = tagsOf(run(base, edited, removed, p));
      expect(b.map((t) => t.label)).toEqual(p === 'remote' ? ['two'] : ['ONE', 'two']);
    },
  );

  it.each(PREFERS)('a tag removed on both sides: gone; added on both: one tag (%s)', (p) => {
    const base = withTags(tag('t1', 'one'));
    expect(tagsOf(run(base, withTags(), withTags(), p))).toEqual([]);
    const both = tagsOf(
      run(
        base,
        withTags(tag('t1', 'one'), tag('tn', 'new')),
        withTags(tag('t1', 'one'), tag('tn', 'new')),
        p,
      ),
    );
    expect(both.map((t) => t.id)).toEqual(['t1', 'tn']);
  });

  it.each(PREFERS)('a tag added on both sides with the same id and differing colours (%s)', (p) => {
    const base = withTags();
    const r = run(
      base,
      withTags(tag('tn', 'new', { color: '#111111' })),
      withTags(tag('tn', 'new', { color: '#222222' })),
      p,
    );
    expect(tagsOf(r)).toEqual([tag('tn', 'new', { color: win(p, '#111111', '#222222') })]);
  });

  it.each(PREFERS)('base null: the tags of both sides, the preferred order first (%s)', (p) => {
    const r = run(
      null,
      withTags(tag('a', 'a'), tag('b', 'b')),
      withTags(tag('c', 'c'), tag('a', 'a')),
      p,
    );
    expect(tagsOf(r).map((t) => t.id)).toEqual(p === 'local' ? ['a', 'b', 'c'] : ['c', 'a', 'b']);
  });

  it.each(PREFERS)('a card with tags on one side only (%s)', (p) => {
    const base = doc({ cards: [card('c1')] });
    const r = run(base, doc({ cards: [card('c1')] }), withTags(tag('t1', 'new')), p);
    expect(tagsOf(r)).toEqual([tag('t1', 'new')]);
  });
});

describe('nested keyed merge: image marks (pins)', () => {
  const withMarks = (marks: Pin[], over: Raw = {}): BoardDoc =>
    doc({ cards: [imageCard('c1', marks, over)] });
  const marksOf = (r: BoardDoc): Pin[] => cardOf(r, 'c1').marks ?? [];

  it.each(PREFERS)('edits to different pins and to different keys of one pin (%s)', (p) => {
    const base = withMarks([pin('p1', 1), pin('p2', 2)]);
    const local = withMarks([pin('p1', 1, { note: 'mine' }), pin('p2', 2)]);
    const remote = withMarks([pin('p1', 1, { x: 0.9 }), pin('p2', 2, { note: 'theirs' })]);
    const m = marksOf(run(base, local, remote, p));
    expect(m[0]).toEqual(pin('p1', 1, { note: 'mine', x: 0.9 }));
    expect(m[1]).toEqual(pin('p2', 2, { note: 'theirs' }));
  });

  it.each(PREFERS)('the same note edited on both sides: the preferred side (%s)', (p) => {
    const base = withMarks([pin('p1', 1)]);
    const r = run(
      base,
      withMarks([pin('p1', 1, { note: 'L' })]),
      withMarks([pin('p1', 1, { note: 'R' })]),
      p,
    );
    expect(marksOf(r)[0]?.note).toBe(win(p, 'L', 'R'));
  });

  it.each(PREFERS)('a pin deleted on one side, untouched on the other: gone (%s)', (p) => {
    const base = withMarks([pin('p1', 1), pin('p2', 2)]);
    expect(
      marksOf(run(base, withMarks([pin('p2', 2)], { mseq: 2 }), base, p)).map((m) => m.id),
    ).toEqual(['p2']);
    expect(
      marksOf(run(base, base, withMarks([pin('p1', 1)], { mseq: 2 }), p)).map((m) => m.id),
    ).toEqual(['p1']);
  });

  it.each(PREFERS)(
    'a pin deleted on one side, edited on the other: the preferred side (%s)',
    (p) => {
      const base = withMarks([pin('p1', 1), pin('p2', 2)]);
      const deleted = withMarks([pin('p2', 2)], { mseq: 2 });
      const edited = withMarks([pin('p1', 1, { note: 'edit' }), pin('p2', 2)]);
      expect(marksOf(run(base, deleted, edited, p)).map((m) => m.id)).toEqual(
        p === 'local' ? ['p2'] : ['p1', 'p2'],
      );
      expect(marksOf(run(base, edited, deleted, p)).map((m) => m.id)).toEqual(
        p === 'remote' ? ['p2'] : ['p1', 'p2'],
      );
    },
  );

  it.each(PREFERS)('each side added a pin: both stay, and clean() numbers them apart (%s)', (p) => {
    const base = withMarks([pin('p1', 1)]);
    // Both took the next number: n 2 twice.
    const local = withMarks([pin('p1', 1), pin('pl', 2, { note: 'L' })]);
    const remote = withMarks([pin('p1', 1), pin('pr', 2, { note: 'R' })]);
    const r = run(base, local, remote, p);
    expect(marksOf(r).map((m) => m.id)).toEqual(
      p === 'local' ? ['p1', 'pl', 'pr'] : ['p1', 'pr', 'pl'],
    );
    const cleaned = clean(r).cards[0]?.marks ?? [];
    expect(cleaned.map((m) => m.id).sort()).toEqual(['p1', 'pl', 'pr']);
    const ns = cleaned.map((m) => m.n);
    expect(new Set(ns).size).toBe(3);
    expect(ns.every((n) => n > 0)).toBe(true);
  });

  it.each(PREFERS)('the image arrives on one side with its marks (%s)', (p) => {
    const base = doc({ cards: [card('c1')] });
    const remote = withMarks([pin('p1', 1, { note: 'n' })]);
    const r = run(base, doc({ cards: [card('c1')] }), remote, p);
    expect(marksOf(r)).toEqual([pin('p1', 1, { note: 'n' })]);
    expect(cardOf(r, 'c1').image).toEqual({ asset: 'img-c1', w: 100, h: 80 });
  });

  it.each(PREFERS)('no marks anywhere: no marks key appears (%s)', (p) => {
    const same = (): BoardDoc => doc({ cards: [card('c1')] });
    expect('marks' in cardOf(run(same(), same(), same(), p), 'c1')).toBe(false);
  });

  it.each(PREFERS)('a pin link survives when both ends do: link keys use pick (%s)', (p) => {
    const base = doc({
      cards: [imageCard('c1', [pin('p1', 1)]), card('c2')],
      links: [link('l1', 'c1', 'c2')],
    });
    const local = doc({
      cards: [imageCard('c1', [pin('p1', 1)]), card('c2')],
      links: [link('l1', 'c1', 'c2', { am: 'p1' })],
    });
    const remote = doc({
      cards: [imageCard('c1', [pin('p1', 1)]), card('c2')],
      links: [link('l1', 'c1', 'c2', { label: 'x' })],
    });
    const l = run(base, local, remote, p).links[0];
    expect(l).toEqual(link('l1', 'c1', 'c2', { am: 'p1', label: 'x' }));
  });
});

// ---------------------------------------------------------------------------
// Rule 4: the set merge of frames[].cards.

describe('rule 4: the set merge of frames[].cards', () => {
  const frameWith = (...cards: string[]): BoardDoc => doc({ frames: [frame('f1', cards)] });
  const members = (r: BoardDoc): string[] => (r.frames[0] as Frame).cards;

  it.each(PREFERS)('an id on both sides stays (%s)', (p) => {
    const base = frameWith('c1', 'c2');
    expect(members(run(base, frameWith('c1', 'c2'), frameWith('c1', 'c2'), p))).toEqual([
      'c1',
      'c2',
    ]);
  });

  it.each(PREFERS)('each side added a different card: both are members (%s)', (p) => {
    const base = frameWith('c1');
    const r = run(base, frameWith('c1', 'c2'), frameWith('c1', 'c3'), p);
    expect(members(r)).toEqual(p === 'local' ? ['c1', 'c2', 'c3'] : ['c1', 'c3', 'c2']);
  });

  it.each(PREFERS)('a card added on one side only (%s)', (p) => {
    const base = frameWith('c1');
    expect(members(run(base, frameWith('c1', 'c2'), base, p))).toEqual(['c1', 'c2']);
    expect(members(run(base, base, frameWith('c1', 'c3'), p))).toEqual(['c1', 'c3']);
  });

  it.each(PREFERS)('both added the same card: one member (%s)', (p) => {
    const base = frameWith('c1');
    expect(members(run(base, frameWith('c1', 'c2'), frameWith('c2', 'c1'), p))).toEqual(
      p === 'local' ? ['c1', 'c2'] : ['c2', 'c1'],
    );
  });

  it.each(PREFERS)('an id in base and missing from either side is gone (%s)', (p) => {
    const base = frameWith('c1', 'c2', 'c3');
    // Removed locally: the remote side still lists it, so it is not "added".
    expect(members(run(base, frameWith('c1', 'c3'), base, p))).toEqual(['c1', 'c3']);
    // Removed remotely.
    expect(members(run(base, base, frameWith('c2', 'c3'), p))).toEqual(['c2', 'c3']);
    // Removed on both sides, and one extra removal on each.
    expect(members(run(base, frameWith('c1'), frameWith('c1', 'c2'), p))).toEqual(['c1']);
  });

  it.each(PREFERS)('a removal on one side and an addition on the other (%s)', (p) => {
    const base = frameWith('c1', 'c2');
    const r = run(base, frameWith('c2'), frameWith('c1', 'c2', 'c3'), p);
    expect(members(r)).toEqual(['c2', 'c3']);
  });

  it.each(PREFERS)('base null: every id on either side stays (%s)', (p) => {
    const r = run(null, frameWith('c1', 'c2'), frameWith('c3', 'c1'), p);
    expect(members(r)).toEqual(p === 'local' ? ['c1', 'c2', 'c3'] : ['c3', 'c1', 'c2']);
  });

  it.each(PREFERS)("the preferred side's order first, then the other side's extras (%s)", (p) => {
    const base = frameWith('c1', 'c2', 'c3');
    const local = frameWith('c3', 'c2', 'c1', 'c7');
    const remote = frameWith('c9', 'c1', 'c2', 'c3');
    expect(members(run(base, local, remote, p))).toEqual(
      p === 'local' ? ['c3', 'c2', 'c1', 'c7', 'c9'] : ['c9', 'c1', 'c2', 'c3', 'c7'],
    );
  });

  it.each(PREFERS)('a frame added on both sides: the members are the union (%s)', (p) => {
    const base = doc();
    const local = doc({ frames: [frame('f9', ['c1'])] });
    const remote = doc({ frames: [frame('f9', ['c2'])] });
    const r = run(base, local, remote, p);
    expect(idsOf(r, 'frames')).toEqual(['f9']);
    expect((r.frames[0] as Frame).cards).toEqual(p === 'local' ? ['c1', 'c2'] : ['c2', 'c1']);
  });

  it.each(PREFERS)('a frame whose other keys changed too (%s)', (p) => {
    const base = frameWith('c1');
    const local = doc({ frames: [frame('f1', ['c1', 'c2'], { title: 'Mine' })] });
    const remote = doc({ frames: [frame('f1', ['c1', 'c3'], { x: 50 })] });
    const f = run(base, local, remote, p).frames[0] as Frame;
    expect(f.title).toBe('Mine');
    expect(f.x).toBe(50);
    expect(new Set(f.cards)).toEqual(new Set(['c1', 'c2', 'c3']));
  });
});

// ---------------------------------------------------------------------------
// Rule 6: card numbers.

describe('rule 6: card numbers', () => {
  const sides = (localNum: number, remoteNum: number): [BoardDoc, BoardDoc, BoardDoc] => {
    const base = doc({ cards: [card('c1')], seq: 3 });
    const local = doc({ cards: [card('c1'), card('lc', { num: localNum })], seq: 3 });
    const remote = doc({ cards: [card('c1'), card('rc', { num: remoteNum })], seq: 3 });
    return [base, local, remote];
  };

  it.each(PREFERS)(
    'a card added on each side with the same num: the remote card keeps it (%s)',
    (p) => {
      const [base, local, remote] = sides(4, 4);
      const r = run(base, local, remote, p);
      expect(cardOf(r, 'rc').num).toBe(4);
      expect('num' in cardOf(r, 'lc')).toBe(false);
      // The rest of the local card is intact.
      expect(cardOf(r, 'lc').title).toBe('LC');
      // clean() gives it the next number, after the highest seq.
      const cleaned = clean(r);
      expect(cleaned.cards.find((c) => c.id === 'rc')?.num).toBe(4);
      expect(cleaned.cards.find((c) => c.id === 'lc')?.num).toBe(5);
      expect(cleaned.seq).toBe(5);
    },
  );

  it.each(PREFERS)('no collision: the local card keeps its num (%s)', (p) => {
    const [base, local, remote] = sides(4, 5);
    const r = run(base, local, remote, p);
    expect(cardOf(r, 'lc').num).toBe(4);
    expect(cardOf(r, 'rc').num).toBe(5);
  });

  it.each(PREFERS)('the next number comes after seq, which is the larger of the two (%s)', (p) => {
    const base = doc({ cards: [card('c1')], seq: 3 });
    const local = doc({ cards: [card('c1'), card('lc', { num: 7 })], seq: 7 });
    const remote = doc({ cards: [card('c1'), card('rc', { num: 7 })], seq: 12 });
    const r = run(base, local, remote, p);
    expect(r.seq).toBe(12);
    expect(clean(r).cards.find((c) => c.id === 'lc')?.num).toBe(13);
  });

  it.each(PREFERS)('it also collides with a card the remote side already had (%s)', (p) => {
    const base = doc({ cards: [card('c1'), card('c2')], seq: 2 });
    const local = doc({ cards: [card('c1'), card('c2'), card('lc', { num: 2 })], seq: 2 });
    const remote = doc({ cards: [card('c1'), card('c2')], seq: 2 });
    const r = run(base, local, remote, p);
    expect(cardOf(r, 'c2').num).toBe(2);
    expect('num' in cardOf(r, 'lc')).toBe(false);
    expect(clean(r).cards.find((c) => c.id === 'lc')?.num).toBe(3);
  });

  it.each(PREFERS)('two local-only cards, one colliding: only that one loses its num (%s)', (p) => {
    const base = doc({ cards: [], seq: 0 });
    const local = doc({
      cards: [card('la', { num: 1 }), card('lb', { num: 2 })],
      seq: 2,
    });
    const remote = doc({ cards: [card('ra', { num: 2 })], seq: 2 });
    const r = run(base, local, remote, p);
    expect(cardOf(r, 'la').num).toBe(1);
    expect('num' in cardOf(r, 'lb')).toBe(false);
    expect(cardOf(r, 'ra').num).toBe(2);
    expect(clean(r).cards.find((c) => c.id === 'lb')?.num).toBe(3);
  });

  it.each(PREFERS)(
    'only a card added locally is touched: an edited old card keeps its num (%s)',
    (p) => {
      const base = doc({ cards: [card('c1', { num: 1 })] });
      const local = doc({ cards: [card('c1', { num: 1, title: 'mine' })] });
      const remote = doc({ cards: [card('c1', { num: 1 }), card('rc', { num: 1 })] });
      const r = run(base, local, remote, p);
      expect(cardOf(r, 'c1').num).toBe(1);
    },
  );

  it.each(PREFERS)('a card added on both sides with the same id is one card, merged (%s)', (p) => {
    const base = doc();
    const local = doc({ cards: [card('c9', { title: 'L' })] });
    const remote = doc({ cards: [card('c9', { title: 'R' })] });
    const r = run(base, local, remote, p);
    expect(r.cards).toHaveLength(1);
    expect(cardOf(r, 'c9').num).toBe(9);
    expect(cardOf(r, 'c9').title).toBe(win(p, 'L', 'R'));
  });

  it.each(PREFERS)('a remote-only card keeps its num whatever the local side added (%s)', (p) => {
    const base = doc();
    const local = doc({ cards: [card('lc', { num: 1 }), card('ld', { num: 2 })], seq: 2 });
    const remote = doc({ cards: [card('ra', { num: 1 }), card('rb', { num: 2 })], seq: 2 });
    const r = run(base, local, remote, p);
    expect(cardOf(r, 'ra').num).toBe(1);
    expect(cardOf(r, 'rb').num).toBe(2);
    const cleaned = clean(r);
    const nums = cleaned.cards.map((c) => c.num).sort((a, b) => a - b);
    expect(nums).toEqual([1, 2, 3, 4]);
    expect(cleaned.cards.find((c) => c.id === 'lc')?.num).toBe(3);
    expect(cleaned.cards.find((c) => c.id === 'ld')?.num).toBe(4);
  });

  it.each(PREFERS)(
    'base null: a local card colliding with a remote card loses its num (%s)',
    (p) => {
      const local = doc({ cards: [card('lc', { num: 1 })] });
      const remote = doc({ cards: [card('rc', { num: 1 })] });
      const r = run(null, local, remote, p);
      expect(cardOf(r, 'rc').num).toBe(1);
      expect('num' in cardOf(r, 'lc')).toBe(false);
      expect(clean(r).cards.find((c) => c.id === 'lc')?.num).toBe(2);
    },
  );
});

// ---------------------------------------------------------------------------
// Rule 7: what clean() repairs after the merge.

describe('rule 7: what clean() repairs needs no rule', () => {
  it.each(PREFERS)('a link to a card the other side deleted is dropped by clean() (%s)', (p) => {
    const base = doc({ cards: [card('c1'), card('c2')] });
    const local = doc({ cards: [card('c1'), card('c2')], links: [link('l9', 'c1', 'c2')] });
    const remote = doc({ cards: [card('c1')] });
    const r = run(base, local, remote, p);
    expect(idsOf(r, 'cards')).toEqual(['c1']);
    expect(clean(r).links).toEqual([]);
  });

  it.each(PREFERS)('a card listed by two frames stays in the first (%s)', (p) => {
    const base = doc({
      cards: [card('c1'), card('c2')],
      frames: [frame('f1', ['c1']), frame('f2', ['c2'])],
    });
    const local = doc({
      cards: [card('c1'), card('c2')],
      frames: [frame('f1', ['c1', 'c2']), frame('f2', ['c2'])],
    });
    const remote = doc({
      cards: [card('c1'), card('c2')],
      frames: [frame('f1', ['c1']), frame('f2', ['c2', 'c1'])],
    });
    const cleaned = clean(run(base, local, remote, p));
    const all = cleaned.frames.flatMap((f) => f.cards);
    expect(all.sort()).toEqual(['c1', 'c2']);
    expect(cleaned.frames[0]?.cards).toContain('c1');
  });

  it.each(PREFERS)('a sub-lane whose parent the other side deleted is dropped (%s)', (p) => {
    const base = doc({ lanes: [lane('L1', 100), lane('L2', 300)], laneDir: 'across' });
    const local = doc({
      lanes: [lane('L1', 100), lane('L2', 300), lane('S1', 40, { parent: 'L1', side: 1 })],
      laneDir: 'across',
    });
    const remote = doc({ lanes: [lane('L2', 300)], laneDir: 'across' });
    const r = run(base, local, remote, p);
    expect(idsOf(r, 'lanes')).toContain('S1');
    expect(clean(r).lanes?.map((l) => l.id)).toEqual(['L2']);
  });

  it.each(PREFERS)('a link to a pin the other side deleted loses the pin reference (%s)', (p) => {
    const base = doc({
      cards: [imageCard('c1', [pin('p1', 1)]), card('c2')],
      links: [link('l1', 'c1', 'c2')],
    });
    const local = doc({
      cards: [imageCard('c1', [pin('p1', 1)]), card('c2')],
      links: [link('l1', 'c1', 'c2', { am: 'p1' })],
    });
    const remote = doc({
      cards: [imageCard('c1', [], { mseq: 1 }), card('c2')],
      links: [link('l1', 'c1', 'c2')],
    });
    const r = run(base, local, remote, p);
    expect(clean(r).links[0]).toEqual(link('l1', 'c1', 'c2'));
  });
});

// ---------------------------------------------------------------------------
// Inputs are not mutated; the result is a fresh value.

describe('inputs are not mutated', () => {
  const busy = (): [BoardDoc, BoardDoc, BoardDoc] => {
    const base = doc({
      cards: [
        card('c1', { tags: [tag('t1', 'one')] }),
        imageCard('c2', [pin('p1', 1)]),
        card('c3'),
      ],
      frames: [frame('f1', ['c1', 'c3'])],
      links: [link('l1', 'c1', 'c2')],
      lanes: [lane('L1', 100)],
      laneDir: 'across',
    });
    const local = doc({
      name: 'Mine',
      cards: [
        card('c1', { tags: [tag('t1', 'one'), tag('tl', 'l')], x: 5 }),
        imageCard('c2', [pin('p1', 1, { note: 'L' }), pin('pl', 2)]),
        card('lc', { num: 4 }),
      ],
      frames: [frame('f1', ['c1', 'lc'])],
      links: [link('l1', 'c1', 'c2', { label: 'L' })],
      lanes: [lane('L1', 150)],
      laneDir: 'down',
      seq: 4,
    });
    const remote = doc({
      cards: [
        card('c1', { tags: [tag('t1', 'uno')], title: 'R' }),
        imageCard('c2', [pin('p1', 1), pin('pr', 2)]),
        card('c3', { done: true }),
        card('rc', { num: 4 }),
      ],
      frames: [frame('f1', ['c1', 'c3', 'rc'], { title: 'R' })],
      links: [],
      lanes: [lane('L1', 100), lane('L2', 300)],
      seq: 4,
    });
    return [base, local, remote];
  };

  it.each(PREFERS)('a deep-frozen base, local and remote merge without a TypeError (%s)', (p) => {
    const [base, local, remote] = busy();
    const before = JSON.stringify([base, local, remote]);
    const r = run(base, local, remote, p);
    expect(Object.isFrozen(base)).toBe(true);
    expect(JSON.stringify([base, local, remote])).toBe(before);
    expect(r.name).toBe('Mine');
  });

  it.each(PREFERS)('a null base with frozen sides (%s)', (p) => {
    const [, local, remote] = busy();
    const before = JSON.stringify([local, remote]);
    run(null, local, remote, p);
    expect(JSON.stringify([local, remote])).toBe(before);
  });

  it.each(PREFERS)('merging twice gives equal results (%s)', (p) => {
    const [b1, l1, r1] = busy();
    const [b2, l2, r2] = busy();
    expect(run(b1, l1, r1, p)).toEqual(run(b2, l2, r2, p));
  });
});

describe('the result after clean() is valid and stable', () => {
  it.each(PREFERS)('a busy merge: unique numbers, members exist, links end at cards (%s)', (p) => {
    const base = doc({
      cards: [card('c1'), card('c2'), card('c3')],
      frames: [frame('f1', ['c1'])],
      links: [link('l1', 'c1', 'c2')],
    });
    const local = doc({
      cards: [card('c1'), card('c2'), card('lc', { num: 4 })],
      frames: [frame('f1', ['c1', 'lc'])],
      links: [link('l1', 'c1', 'c2'), link('l2', 'c2', 'lc')],
      seq: 4,
    });
    const remote = doc({
      cards: [card('c1', { title: 'R' }), card('c3'), card('rc', { num: 4 })],
      frames: [frame('f1', ['c1', 'rc'])],
      links: [link('l1', 'c1', 'c2')],
      seq: 4,
    });
    const cleaned = clean(run(base, local, remote, p));
    const ids = new Set(cleaned.cards.map((c) => c.id));
    expect(new Set(cleaned.cards.map((c) => c.num)).size).toBe(cleaned.cards.length);
    expect(cleaned.cards.every((c) => c.num > 0 && c.num <= cleaned.seq)).toBe(true);
    for (const f of cleaned.frames) for (const id of f.cards) expect(ids.has(id)).toBe(true);
    for (const l of cleaned.links) {
      expect(ids.has(l.a)).toBe(true);
      expect(ids.has(l.b)).toBe(true);
    }
    expect(clean(cleaned)).toEqual(cleaned);
  });
});

// ---------------------------------------------------------------------------
// Generated boards (fixed seeds, so a failure reproduces with the same index).

const CARD_IDS = ['k1', 'k2', 'k3', 'k4', 'k5'];

function genBase(rng: Rng): BoardDoc {
  const n = rng.range(0, 5);
  const cards = CARD_IDS.slice(0, n).map((id, i) =>
    card(id, {
      x: rng.range(0, 5) * 10,
      title: rng.pick(['A', 'B', 'C']),
      done: rng.chance(0.3),
      tags: rng.chance(0.5) ? [tag(`t${i}a`, 'x'), tag(`t${i}b`, 'y')] : [],
      ...(rng.chance(0.3) ? { w: 200 } : {}),
    }),
  );
  const frames = ['f1', 'f2'].slice(0, rng.range(0, 2)).map((id) =>
    frame(
      id,
      CARD_IDS.slice(0, n).filter(() => rng.chance(0.4)),
    ),
  );
  const links = n >= 2 ? [link('l1', 'k1', 'k2')].slice(0, rng.range(0, 1)) : [];
  const lanes = ['L1', 'L2'].slice(0, rng.range(0, 2)).map((id, i) => lane(id, 100 + i * 200));
  return doc({
    cards,
    frames,
    links,
    ...(lanes.length ? { lanes, laneDir: 'across' } : {}),
    seq: n + rng.range(0, 2),
  });
}

/** One side's edits. Numbers of added cards are disjoint between the sides, so rule 6 never applies. */
function edit(rng: Rng, base: BoardDoc, side: 'l' | 'r'): BoardDoc {
  const d = structuredClone(base) as BoardDoc;
  if (rng.chance(0.2)) d.name = `Name ${side}${rng.int(3)}`;
  if (rng.chance(0.1)) d.createdAt += rng.int(3);
  d.cards = d.cards.filter(() => !rng.chance(0.15));
  for (const c of d.cards) {
    if (rng.chance(0.3)) c.title = rng.pick(['A', 'B', 'C', `T${side}`]);
    if (rng.chance(0.2)) c.x = rng.range(0, 5) * 10;
    if (rng.chance(0.15)) {
      if (c.w === undefined) c.w = rng.pick([200, 300]);
      else delete c.w;
    }
    if (rng.chance(0.3)) {
      const k = rng.int(3);
      if (k === 0 && !c.tags.some((t) => t.id === `t${side}`)) c.tags.push(tag(`t${side}`, side));
      else if (k === 1) c.tags.pop();
      else if (c.tags[0]) c.tags[0].label = rng.pick(['x', 'y', `L${side}`]);
    }
  }
  const num = side === 'l' ? 100 : 200;
  let seq = d.seq;
  if (rng.chance(0.4)) {
    d.cards.push(card(`${side}c1`, { num, title: `new ${side}` }));
    seq = Math.max(seq, num);
  }
  if (rng.chance(0.15)) {
    d.cards.push(card('sh1', { num: 300, title: rng.pick(['S1', 'S2']) }));
    seq = Math.max(seq, 300);
  }
  d.seq = seq;
  if (rng.chance(0.2)) d.cards = rng.shuffle(d.cards);
  d.frames = d.frames.filter(() => !rng.chance(0.1));
  const pool = [...CARD_IDS, `${side}c1`, 'sh1'];
  for (const f of d.frames) {
    if (rng.chance(0.3)) {
      const id = rng.pick(pool);
      f.cards = f.cards.includes(id) ? f.cards.filter((x) => x !== id) : [...f.cards, id];
    }
    if (rng.chance(0.2)) f.title = rng.pick(['F', `F${side}`]);
  }
  if (rng.chance(0.15))
    d.frames.push(
      frame(
        `${side}f`,
        pool.filter(() => rng.chance(0.3)),
      ),
    );
  if (rng.chance(0.1))
    d.frames.push(
      frame(
        'shf',
        pool.filter(() => rng.chance(0.3)),
      ),
    );
  d.links = d.links.filter(() => !rng.chance(0.2));
  for (const l of d.links)
    if (rng.chance(0.3)) l.dir = rng.pick(['forward', 'both', 'none'] as const);
  if (rng.chance(0.2)) d.links.push(link(`${side}l`, 'k1', 'k2', { label: side }));
  const lanes = [...(d.lanes ?? [])].filter(() => !rng.chance(0.15));
  for (const l of lanes) if (rng.chance(0.3)) l.at = rng.range(0, 6) * 50;
  if (rng.chance(0.15)) lanes.push(lane(`${side}L`, rng.range(0, 6) * 50));
  if (lanes.length) {
    d.lanes = lanes;
    if (rng.chance(0.2)) d.laneDir = rng.pick(['across', 'down'] as const);
  } else delete d.lanes;
  return d;
}

const byId = <T extends { id: string }>(xs: readonly T[] | undefined): T[] =>
  [...(xs ?? [])].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/** A body as plain data. `sorted` ignores the order of every list. */
function shapeOf(d: BoardDoc, sorted: boolean): unknown {
  const ord = <T extends { id: string }>(xs: readonly T[] | undefined): T[] =>
    sorted ? byId(xs) : [...(xs ?? [])];
  return JSON.parse(
    JSON.stringify({
      name: d.name,
      createdAt: d.createdAt,
      seq: d.seq,
      laneDir: d.laneDir,
      cards: ord(d.cards).map((c) => ({
        ...c,
        tags: ord(c.tags),
        marks: c.marks ? ord(c.marks) : undefined,
      })),
      frames: ord(d.frames).map((f) => ({ ...f, cards: sorted ? [...f.cards].sort() : f.cards })),
      links: ord(d.links),
      lanes: ord(d.lanes),
    }),
  );
}

const N = 300;

describe('generated boards', () => {
  it('both sides made the same edits: the result is that body (any base, any prefer)', () => {
    const rng = makeRng(0x6d01);
    for (let i = 0; i < N; i++) {
      const base = genBase(rng);
      const x = edit(rng, base, 'l');
      for (const p of PREFERS) {
        const r = run(base, structuredClone(x), structuredClone(x), p);
        expect(shapeOf(r, false), `case ${i} prefer ${p}`).toEqual(shapeOf(x, false));
      }
    }
  });

  it('the remote side did not change: the result is the local body', () => {
    const rng = makeRng(0x6d02);
    for (let i = 0; i < N; i++) {
      const base = genBase(rng);
      const local = edit(rng, base, 'l');
      for (const p of PREFERS) {
        const r = run(base, local, structuredClone(base), p);
        // Order follows the preferred side, here the unchanged one when prefer is remote.
        expect(shapeOf(r, p === 'remote'), `case ${i} prefer ${p}`).toEqual(
          shapeOf(local, p === 'remote'),
        );
      }
    }
  });

  it('the local side did not change: the result is the remote body', () => {
    const rng = makeRng(0x6d03);
    for (let i = 0; i < N; i++) {
      const base = genBase(rng);
      const remote = edit(rng, base, 'r');
      for (const p of PREFERS) {
        const r = run(base, structuredClone(base), remote, p);
        expect(shapeOf(r, p === 'local'), `case ${i} prefer ${p}`).toEqual(
          shapeOf(remote, p === 'local'),
        );
      }
    }
  });

  it('swapping the sides and the preference gives the same result', () => {
    const rng = makeRng(0x6d04);
    for (let i = 0; i < N; i++) {
      const base = genBase(rng);
      const l = edit(rng, base, 'l');
      const r = edit(rng, base, 'r');
      for (const p of PREFERS) {
        const a = run(base, structuredClone(l), structuredClone(r), p);
        const b = run(base, structuredClone(r), structuredClone(l), other(p));
        expect(shapeOf(a, false), `case ${i} prefer ${p}`).toEqual(shapeOf(b, false));
      }
    }
  });

  it('no id appears that no side had, no id twice, and a deletion both sides made holds', () => {
    const rng = makeRng(0x6d05);
    for (let i = 0; i < N; i++) {
      const base = genBase(rng);
      const l = edit(rng, base, 'l');
      const r = edit(rng, base, 'r');
      for (const p of PREFERS) {
        const res = run(base, l, r, p);
        for (const name of ['cards', 'frames', 'links', 'lanes']) {
          const ids = idsOf(res, name) as string[];
          expect(new Set(ids).size, `case ${i} ${name}`).toBe(ids.length);
          const known = new Set([...idsOf(base, name), ...idsOf(l, name), ...idsOf(r, name)]);
          for (const id of ids) expect(known.has(id)).toBe(true);
          const lIds = new Set(idsOf(l, name));
          const rIds = new Set(idsOf(r, name));
          for (const id of idsOf(base, name)) {
            if (!lIds.has(id) && !rIds.has(id)) expect(ids).not.toContain(id);
          }
          // An element only one side added is kept.
          for (const id of lIds) if (!idsOf(base, name).includes(id)) expect(ids).toContain(id);
          for (const id of rIds) if (!idsOf(base, name).includes(id)) expect(ids).toContain(id);
        }
        expect(res.seq).toBe(Math.max(l.seq, r.seq));
      }
    }
  });

  it('a conflicting name or createdAt goes to the preferred side', () => {
    const rng = makeRng(0x6d06);
    for (let i = 0; i < N; i++) {
      const base = genBase(rng);
      const l = edit(rng, base, 'l');
      const r = edit(rng, base, 'r');
      for (const p of PREFERS) {
        const res = run(base, l, r, p);
        const pref = win(p, l, r);
        const oth = win(p, r, l);
        for (const k of ['name', 'createdAt'] as const) {
          const expected = pref[k] === base[k] ? oth[k] : oth[k] === base[k] ? pref[k] : pref[k];
          expect(res[k], `case ${i} ${k}`).toBe(expected);
        }
      }
    }
  });

  it('base null: every element of either side is kept, the preferred side first', () => {
    const rng = makeRng(0x6d07);
    for (let i = 0; i < N; i++) {
      const base = genBase(rng);
      const l = edit(rng, base, 'l');
      const r = edit(rng, base, 'r');
      for (const p of PREFERS) {
        const res = run(null, l, r, p);
        const pref = win(p, l, r);
        const oth = win(p, r, l);
        for (const name of ['cards', 'frames', 'links', 'lanes']) {
          const first = idsOf(pref, name);
          const expected = [...first, ...idsOf(oth, name).filter((id) => !first.includes(id))];
          expect(idsOf(res, name), `case ${i} ${name} prefer ${p}`).toEqual(expected);
        }
        for (const f of res.frames) {
          const pf = pref.frames.find((x) => x.id === f.id)?.cards ?? [];
          const po = oth.frames.find((x) => x.id === f.id)?.cards ?? [];
          expect(f.cards, `case ${i} frame ${f.id}`).toEqual([
            ...pf,
            ...po.filter((id) => !pf.includes(id)),
          ]);
        }
      }
    }
  });
});

// snapState(board): snapshots of its answers.
//
// v1: `const snapState = () => JSON.stringify(clean(state))`. It reads the
// closure's `state`; the new function takes the board. The text
// excludes `meta` (name, createdAt) and anything else clean() drops, and its
// key order (cards, seq, frames, links) is persisted behaviour: it is what
// the undo stack holds and what two checkpoints are compared by.
import { describe, expect, it } from 'vitest';
import { clean } from '../../../src/schema/clean';
import { outcome, useSnapshot, type Outcome } from '../shared/snapshot';
import { deepFreeze, makeRng, shape } from './helpers';
import { genBoard } from './messy-board';
import { snapState } from './subject';

const snap = useSnapshot();

/** snapState of the board, recorded in the snapshot. */
function record(board: unknown, label?: string): Outcome {
  const got = outcome(() => snapState(board));
  snap.add(got, label);
  return got;
}

const text = (o: Outcome): string => {
  if ('threw' in o) throw new Error(`threw ${o.threw}`);
  return o.ok as string;
};

describe('snapState: hand-picked boards', () => {
  it('writes the empty board with its keys in the order cards, seq, frames, links', () => {
    const got = record({ cards: [], links: [], frames: [], seq: 0 });
    expect(text(got)).toBe('{"cards":[],"seq":0,"frames":[],"links":[]}');
  });

  it('writes a card with its fields in clean() order and the card number last', () => {
    const got = record({
      cards: [{ id: 'a', x: 1.4, y: 2.6, title: 'T' }],
      links: [],
      frames: [],
      seq: 0,
    });
    expect(text(got)).toBe(
      '{"cards":[{"id":"a","x":1,"y":3,"title":"T","desc":"","done":false,"tags":[],"num":1}],' +
        '"seq":1,"frames":[],"links":[]}',
    );
  });

  it('returns a string', () => {
    const got = record({ cards: [] });
    expect(typeof text(got)).toBe('string');
  });

  it('turns a board with nothing in it, or no board at all, into the empty board', () => {
    for (const board of [{}, null, undefined, 0, '', 'x', 5, true, [], [1, 2]]) {
      const got = record(board, shape(board));
      expect(text(got)).toBe('{"cards":[],"seq":0,"frames":[],"links":[]}');
    }
  });

  it('leaves out meta: name, createdAt and any key clean() does not know', () => {
    const plain = { cards: [{ id: 'a', x: 5, y: 6 }], links: [], frames: [], seq: 1 };
    const withMeta = { name: 'My board', createdAt: 1767225600000, extra: [1, 2], ...plain };
    const a = record(plain);
    const b = record(withMeta);
    expect(text(b)).toBe(text(a));
    expect(text(b)).not.toContain('My board');
  });

  it('is the same text for two boards that clean() makes the same', () => {
    const a = record({ cards: [{ id: 'a', x: 1.2 }] });
    const b = record({ cards: [{ id: 'a', x: 1, title: 0, junk: 1 }], seq: 'x' });
    expect(text(b)).toBe(text(a));
  });

  it('tells two boards that differ in one field apart', () => {
    const a = record({ cards: [{ id: 'a', x: 1 }] });
    const b = record({ cards: [{ id: 'a', x: 2 }] });
    const c = record({ cards: [{ id: 'a', x: 1, done: true }] });
    expect(new Set([text(a), text(b), text(c)]).size).toBe(3);
  });

  it('keeps links, frames, tags and pins (what undo has to bring back)', () => {
    const board = {
      cards: [
        {
          id: 'a',
          x: 0,
          y: 0,
          tags: [{ id: 't', prop: 'type', label: 'goal', color: '#123456' }],
          image: { asset: 'img-1', w: 100, h: 50 },
          marks: [{ id: 'p', n: 1, x: 0.5, y: 0.5, note: 'n' }],
        },
        { id: 'b', x: 400, y: 0 },
      ],
      links: [{ id: 'l', a: 'a', b: 'b', dir: 'both', as: 'right', bs: 'left', label: ' hi ' }],
      frames: [{ id: 'f', title: 'F', x: 0, y: 0, w: 500, h: 300, cards: ['a', 'zz'] }],
      seq: 2,
    };
    const got = record(board);
    const parsed = JSON.parse(text(got)) as {
      links: { label?: string }[];
      frames: { cards: string[] }[];
    };
    expect(parsed.links[0]?.label).toBe('hi');
    expect(parsed.frames[0]?.cards).toEqual(['a']);
  });

  it('does not change the board it is given, frozen or not', () => {
    const board = { cards: [{ id: 'a', x: 1.5, title: 7, tags: [{ id: 't', label: 'Goal' }] }] };
    const before = shape(board);
    record(deepFreeze(structuredClone(board)));
    record(board);
    expect(shape(board)).toBe(before);
  });

  it('throws what clean() throws: a TypeError for a BigInt or a Symbol in a number field', () => {
    for (const board of [
      0n,
      { cards: [{ id: 'a', x: Symbol('x') }] },
      { cards: [{ id: 'a', x: 0n }] },
      { cards: [{ id: 'a', w: 1n }] },
    ]) {
      const got = record(board);
      expect(got).toEqual({ threw: 'TypeError' });
    }
  });

  it('keeps clean()s quirks: duplicate card ids stay, a taken card number is renumbered', () => {
    const got = record({
      cards: [
        { id: 'a', x: 0, num: 3 },
        { id: 'a', x: 1, num: 3 },
      ],
    });
    const cards = (JSON.parse(text(got)) as { cards: { num: number }[] }).cards;
    expect(cards.map((c) => c.num)).toEqual([3, 4]);
  });
});

describe('snapState: generated boards', () => {
  it('writes 400 messy boards (wrong types, missing ids, duplicate numbers, dangling links, bad pins)', () => {
    let wrote = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const got = record(genBoard(makeRng(seed)), `seed ${seed}`);
      if (!('threw' in got)) wrote++;
    }
    // clean() accepts nearly everything, so most boards give text; the throwing path is the hand-picked case above.
    expect(wrote).toBeGreaterThan(300);
  });

  it('equals JSON.stringify(clean(board)) with the schema module, as modules.md says', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const board = genBoard(makeRng(1000 + seed));
      const want = outcome(() => JSON.stringify(clean(board)));
      expect(
        outcome(() => snapState(board)),
        `seed ${seed}`,
      ).toEqual(want);
    }
  });

  it('does not change a messy board it is given', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const board = genBoard(makeRng(2000 + seed));
      const before = shape(board);
      outcome(() => snapState(board));
      expect(shape(board), `seed ${seed}`).toBe(before);
    }
  });

  it('gives the same text for a board with or without meta, whatever the board is', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const board = genBoard(makeRng(3000 + seed));
      if (!board || typeof board !== 'object' || Array.isArray(board)) continue;
      const withMeta = { ...(board as Record<string, unknown>), name: 'N', createdAt: 7 };
      expect(
        outcome(() => snapState(withMeta)),
        `seed ${seed}`,
      ).toEqual(outcome(() => snapState(board)));
    }
  });

  it('writes text that parses back into the four board keys, in order', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const got = outcome(() => snapState(genBoard(makeRng(4000 + seed))));
      if ('threw' in got) continue;
      expect(Object.keys(JSON.parse(got.ok as string) as object), `seed ${seed}`).toEqual([
        'cards',
        'seq',
        'frames',
        'links',
      ]);
    }
  });
});

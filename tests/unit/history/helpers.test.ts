// Self-tests of the helpers: they must be able to tell values apart, and the
// board generators must make what the tests think they make.
import { describe, expect, it } from 'vitest';
import { clean } from '../../../src/schema/clean';
import {
  deepFreeze,
  editBoard,
  emptyBoard,
  genSmallBoard,
  makeRng,
  shape,
  unsidedLinkBoard,
} from './helpers';
import { genBoard } from './messy-board';

describe('shape', () => {
  it('tells -0 from 0, NaN from null, and notices key order, undefined keys and holes', () => {
    expect(shape(-0)).not.toBe(shape(0));
    expect(shape(NaN)).not.toBe(shape(null));
    expect(shape({ a: 1, b: 2 })).not.toBe(shape({ b: 2, a: 1 }));
    expect(shape({ a: 1, b: undefined })).not.toBe(shape({ a: 1 }));
    expect(shape([1, , 3])).not.toBe(shape([1, undefined, 3]));
    expect(shape(null)).not.toBe(shape('null'));
  });
});

describe('the board generators', () => {
  it('are repeatable: the same seed gives the same board and edit', () => {
    const a = genSmallBoard(makeRng(7));
    const b = genSmallBoard(makeRng(7));
    expect(shape(a)).toBe(shape(b));
    expect(shape(editBoard(makeRng(3), a))).toBe(shape(editBoard(makeRng(3), b)));
    expect(shape(genBoard(makeRng(9)))).toBe(shape(genBoard(makeRng(9))));
  });

  it('give different boards for different seeds, and edits that change things', () => {
    const boards = new Set<string>();
    let changed = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const board = genSmallBoard(makeRng(seed));
      boards.add(shape(board));
      if (shape(editBoard(makeRng(seed + 1000), board)) !== shape(board)) changed++;
    }
    expect(boards.size).toBeGreaterThan(50);
    expect(changed).toBeGreaterThan(60);
  });

  it('an edit does not change the board it is given', () => {
    const board = deepFreeze(genSmallBoard(makeRng(4)));
    const before = shape(board);
    for (let seed = 1; seed <= 50; seed++) editBoard(makeRng(seed), board);
    expect(shape(board)).toBe(before);
  });

  it('make boards clean() keeps as they are (so an edit is what the user did)', () => {
    for (let seed = 1; seed <= 100; seed++) {
      let board = genSmallBoard(makeRng(seed));
      for (let i = 0; i < 4; i++) board = editBoard(makeRng(seed * 10 + i), board);
      const cleaned = JSON.parse(JSON.stringify(clean(board))) as typeof board;
      expect(
        cleaned.cards.map((c) => c.id),
        `seed ${seed}`,
      ).toEqual(board.cards.map((c) => c.id));
      expect(
        cleaned.links.map((l) => l.id),
        `seed ${seed}`,
      ).toEqual(board.links.map((l) => l.id));
    }
  });

  it('the link boards have no sides until v1 renders them', () => {
    const board = JSON.stringify(clean(unsidedLinkBoard()));
    expect(board).not.toContain('"as"');
    expect(JSON.stringify(emptyBoard())).toBe('{"cards":[],"links":[],"frames":[],"seq":0}');
  });

  it('the messy generator reaches wrong types and missing parts', () => {
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 200; seed++) {
      const b = genBoard(makeRng(seed));
      kinds.add(b === null ? 'null' : Array.isArray(b) ? 'array' : typeof b);
    }
    expect(kinds.has('object')).toBe(true);
    expect(kinds.size).toBeGreaterThan(2);
  });
});

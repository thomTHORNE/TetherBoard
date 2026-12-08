// Self-tests of the helpers and the rig: they must be able to fail, work across
// the oracle's realm, and put v1 in the state the differential tests think they
// put it in.
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  comparable,
  deepFreeze,
  editBoard,
  emptyBoard,
  errorName,
  genSmallBoard,
  makeRng,
  nthBoard,
  outcome,
  shape,
  unsidedLinkBoard,
  useHarness,
  v1Board,
} from './helpers';
import { genBoard } from './messy-board';
import { startRig } from './rig';

const hx = useHarness();

describe('shape, outcome and comparable', () => {
  it('tell -0 from 0, NaN from null, and notice key order, undefined keys and holes', () => {
    expect(shape(-0)).not.toBe(shape(0));
    expect(shape(NaN)).not.toBe(shape(null));
    expect(shape({ a: 1, b: 2 })).not.toBe(shape({ b: 2, a: 1 }));
    expect(shape({ a: 1, b: undefined })).not.toBe(shape({ a: 1 }));
    expect(shape([1, , 3])).not.toBe(shape([1, undefined, 3]));
    expect(shape(null)).not.toBe(shape('null'));
  });

  it('tell a returned value from an error, and one error name from another', () => {
    const value = outcome(() => 'x');
    const threw = outcome(() => {
      throw new TypeError('x');
    });
    const threwOther = outcome(() => {
      throw new RangeError('x');
    });
    expect(comparable(value)).not.toBe(comparable(threw));
    expect(comparable(threw)).not.toBe(comparable(threwOther));
    expect(comparable(threw)).toBe(
      comparable(
        outcome(() => {
          throw new TypeError('another message');
        }),
      ),
    );
  });

  it('read an error name across realms (an oracle TypeError is not an Error here)', () => {
    const foreign = vm.runInNewContext('try { null.x } catch (e) { e }') as unknown;
    expect(foreign instanceof Error).toBe(false);
    expect(errorName(foreign)).toBe('TypeError');
    expect(errorName('str')).toBe('string');
    expect(errorName(null)).toBe('object');
  });

  it('treat a foreign array like a local one', () => {
    const foreign = vm.runInNewContext('["a", ["b"]]') as unknown;
    expect(shape(foreign)).toBe(shape(['a', ['b']]));
  });

  it('deepFreeze freezes nested values', () => {
    const v = deepFreeze({ a: [{ b: 1 }] });
    expect(Object.isFrozen(v.a[0])).toBe(true);
  });
});

describe('the oracle and the v1 scene', () => {
  it('records what v1 hands to JSON.parse, and only v1', () => {
    const { v1, parsed } = hx();
    parsed.length = 0;
    JSON.parse('{}');
    expect(parsed).toEqual([]);
    const win = v1.window as unknown as { JSON: JSON };
    win.JSON.parse('{"a":1}');
    expect(parsed).toEqual(['{"a":1}']);
    parsed.length = 0;
  });

  it('startRig makes v1 ready: loaded, writable, idle, no current board, empty history', () => {
    const { v1 } = hx();
    v1.set('readOnly', true);
    v1.set('dragCardId', 'x');
    v1.set('currentId', 'b1');
    const rig = startRig(hx(), nthBoard(1));
    expect(v1.get('readOnly')).toBe(false);
    expect(v1.get('loaded')).toBe(true);
    expect(v1.get('dragCardId')).toBeNull();
    expect(v1.get('currentId')).toBeNull();
    expect(shape(v1.get('undoStack'))).toBe('[]');
    expect(shape(v1.get('redoStack'))).toBe('[]');
    expect(v1.get('histSnap')).toBe(rig.snap());
  });

  it('v1 really applies a snapshot in undo (the spy sees it and the stacks move)', () => {
    const rig = startRig(hx(), nthBoard(1));
    rig.edit(nthBoard(2));
    rig.checkpoint();
    const r = rig.undo();
    expect(r.applied).toBe(r.returned);
    expect(r.returned).not.toBeNull();
    expect(rig.v1.get('redoStack')).toHaveLength(1);
  });
});

describe('the rig can fail', () => {
  const diverge: [string, (rig: ReturnType<typeof startRig>) => void][] = [
    ['an extra undo entry', (rig) => rig.h.undo.push('x')],
    ['an extra redo entry', (rig) => rig.h.redo.push('x')],
    ['a stale snapshot', (rig) => void (rig.h.snap = 'stale')],
    ['a missing snapshot', (rig) => void (rig.h.snap = null)],
  ];

  for (const [name, mutate] of diverge) {
    it(`check() fails on ${name}`, () => {
      const rig = startRig(hx(), nthBoard(1));
      rig.edit(nthBoard(2));
      rig.checkpoint();
      rig.check();
      mutate(rig);
      expect(() => rig.check()).toThrow();
    });
  }

  it('check() fails when v1 has a timer the new side does not know about', () => {
    const rig = startRig(hx(), nthBoard(1));
    rig.v1.fn.histTouch();
    expect(() => rig.check()).toThrow();
    rig.v1.fn.histReset();
  });

  it('check() fails when the new side thinks a timer is armed and v1 has none', () => {
    const rig = startRig(hx(), nthBoard(1));
    rig.touch();
    rig.check();
    rig.v1.fn.histReset();
    expect(() => rig.check()).toThrow();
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
    const { v1 } = hx();
    for (let seed = 1; seed <= 100; seed++) {
      let board = genSmallBoard(makeRng(seed));
      for (let i = 0; i < 4; i++) board = editBoard(makeRng(seed * 10 + i), board);
      const cleaned = JSON.parse(JSON.stringify(v1Board(v1, board))) as typeof board;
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
    const { v1 } = hx();
    const board = JSON.stringify(v1Board(v1, unsidedLinkBoard()));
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

describe('makeRng', () => {
  it('is deterministic and covers its range', () => {
    const a = makeRng(5);
    const b = makeRng(5);
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const x = a.int(10);
      expect(x).toBe(b.int(10));
      seen.add(x);
    }
    expect(seen.size).toBe(10);
    expect(makeRng(1).next()).not.toBe(makeRng(2).next());
  });
});

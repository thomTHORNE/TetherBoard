// undoStep and redoStep: the stack moves of v1's undo() and redo(), driven
// through v1's real functions.
//
// v1:
//   undo():  if (readOnly || !loaded || histBusy()) return;
//            histCheckpoint();
//            if (!undoStack.length) return;            // before anything moves
//            redoStack.push(histSnap);
//            const prev = undoStack.pop();
//            const keep = redoStack;
//            histApply(prev);                          // applies, sets histSnap
//            redoStack = keep; syncHistUI();
//   redo():  same guards and checkpoint;
//            if (!redoStack.length) return;
//            const next = redoStack.pop();
//            undoStack.push(histSnap);                 // a plain push: no cap, redo not cleared
//            const keep = redoStack;
//            histApply(next);
//            redoStack = keep; syncHistUI();
// The guards, the checkpoint and histApply belong to features/history; the
// rig does the same around undoStep/redoStep. After a step that returns a
// string, features/history sets h.snap itself (apply-snapshot.test.ts).
import { describe, expect, it } from 'vitest';
import { boardOf, cardAt, nthBoard, shape, useHarness } from './helpers';
import { startRig, type Rig } from './rig';
import { HIST_MAX, redoStep, undoStep, snapState, type HistoryState } from './subject';

const hx = useHarness();

const state = (undo: string[], redo: string[], snap: string | null): HistoryState => ({
  undo,
  redo,
  snap,
});

/** A rig whose board went through boards 1..n (one checkpoint each): undo holds boards 1..n-1, snap is board n. */
function grown(n: number): { rig: Rig; snaps: string[] } {
  const rig = startRig(hx(), nthBoard(1));
  const snaps = [rig.snap()];
  for (let i = 2; i <= n; i++) {
    rig.edit(nthBoard(i));
    rig.checkpoint();
    snaps.push(rig.snap());
  }
  return { rig, snaps };
}

describe('undoStep and redoStep on plain strings', () => {
  it('undoStep moves the snapshot to redo and returns the last undo entry', () => {
    const h = state(['a', 'b'], ['r'], 'c');
    expect(undoStep(h)).toBe('b');
    expect(h.undo).toEqual(['a']);
    expect(h.redo).toEqual(['r', 'c']);
  });

  it('redoStep moves the snapshot to undo and returns the last redo entry', () => {
    const h = state(['a'], ['r1', 'r2'], 'c');
    expect(redoStep(h)).toBe('r2');
    expect(h.undo).toEqual(['a', 'c']);
    expect(h.redo).toEqual(['r1']);
  });

  it('neither sets snap: the caller recomputes it after applying (v1 sets histSnap in histApply)', () => {
    const a = state(['a'], [], 'c');
    undoStep(a);
    expect(a.snap).toBe('c');
    const b = state([], ['r'], 'c');
    redoStep(b);
    expect(b.snap).toBe('c');
  });

  it('undoStep on an empty undo stack returns null and changes nothing, redo included', () => {
    const redo = ['r'];
    const h = state([], redo, 'c');
    expect(undoStep(h)).toBeNull();
    expect(h).toEqual(state([], ['r'], 'c'));
    expect(h.redo).toBe(redo);
  });

  it('redoStep on an empty redo stack returns null and changes nothing, undo included', () => {
    const undo = ['a'];
    const h = state(undo, [], 'c');
    expect(redoStep(h)).toBeNull();
    expect(h).toEqual(state(['a'], [], 'c'));
    expect(h.undo).toBe(undo);
  });

  it('both are null on empty stacks', () => {
    expect(undoStep(state([], [], 'c'))).toBeNull();
    expect(redoStep(state([], [], 'c'))).toBeNull();
  });

  it('return an empty-string entry as the string it is, not as "nothing"', () => {
    expect(undoStep(state([''], [], 'c'))).toBe('');
    expect(redoStep(state([], [''], 'c'))).toBe('');
  });

  it('pop from the end, so the entries come back in reverse order', () => {
    const h = state(['1', '2', '3'], [], 'now');
    expect([undoStep(h), undoStep(h), undoStep(h), undoStep(h)]).toEqual(['3', '2', '1', null]);
  });

  it('redoStep does not apply the cap and does not clear redo, as v1 (a plain push)', () => {
    // undo + redo cannot exceed 100 through the app, so 101 is only reachable
    // by setting the stacks; the new function must still behave like v1.
    const { v1 } = hx();
    const rig = startRig(hx(), nthBoard(1));
    const valid = Array.from({ length: HIST_MAX }, (_, i) =>
      snapState(v1.fn.clean(nthBoard(i + 10))),
    );
    rig.setHistory(valid, [snapState(v1.fn.clean(nthBoard(500)))], rig.snap());
    const r = rig.redo();
    rig.check();
    expect(r.returned).toBe(snapState(v1.fn.clean(nthBoard(500))));
    expect(rig.h.undo.length).toBe(HIST_MAX + 1);
    expect(rig.h.undo[0]).toBe(valid[0]);
  });
});

describe('undo and redo against v1', () => {
  it('on empty stacks: undo and redo return null and nothing moves', () => {
    const rig = startRig(hx(), nthBoard(1));
    for (let i = 0; i < 3; i++) {
      expect(rig.undo().returned).toBeNull();
      rig.check('undo');
      expect(rig.redo().returned).toBeNull();
      rig.check('redo');
    }
    expect(rig.h.undo).toEqual([]);
    expect(rig.h.redo).toEqual([]);
  });

  it('undo when undo is empty leaves redo alone (v1 returns before pushing)', () => {
    const rig = startRig(hx(), nthBoard(1));
    rig.setHistory([], ['r1', 'r2'], rig.snap());
    const r = rig.undo();
    rig.check();
    expect(r.returned).toBeNull();
    expect(rig.h.redo).toEqual(['r1', 'r2']);
    expect(rig.h.snap).toBe(rig.snap());
  });

  it('redo when redo is empty leaves undo alone (v1 returns before pushing)', () => {
    const rig = startRig(hx(), nthBoard(1));
    rig.setHistory(['u1', 'u2'], [], rig.snap());
    const r = rig.redo();
    rig.check();
    expect(r.returned).toBeNull();
    expect(rig.h.undo).toEqual(['u1', 'u2']);
  });

  it('undo returns the previous checkpoint and parks the current one on redo', () => {
    const { rig, snaps } = grown(3);
    const r = rig.undo();
    rig.check();
    expect(r.returned).toBe(snaps[1]);
    expect(r.applied).toBe(snaps[1]);
    expect(rig.h.undo).toEqual([snaps[0]]);
    expect(rig.h.redo).toEqual([snaps[2]]);
    expect(rig.h.snap).toBe(snaps[1]);
  });

  it('undo down to the start, then null; redo back up, then null', () => {
    const { rig, snaps } = grown(6);
    const down: (string | null)[] = [];
    for (let i = 0; i < 7; i++) {
      down.push(rig.undo().returned);
      rig.check(`undo ${i}`);
    }
    expect(down).toEqual([snaps[4], snaps[3], snaps[2], snaps[1], snaps[0], null, null]);
    const up: (string | null)[] = [];
    for (let i = 0; i < 7; i++) {
      up.push(rig.redo().returned);
      rig.check(`redo ${i}`);
    }
    expect(up).toEqual([snaps[1], snaps[2], snaps[3], snaps[4], snaps[5], null, null]);
    expect(rig.h.undo).toEqual(snaps.slice(0, 5));
    expect(rig.h.redo).toEqual([]);
  });

  it('undo then redo returns what the board was before the undo', () => {
    const { rig, snaps } = grown(4);
    const u = rig.undo();
    const r = rig.redo();
    rig.check();
    expect(u.before).toBe(snaps[3]);
    expect(r.returned).toBe(snaps[3]);
    expect(rig.h.snap).toBe(snaps[3]);
    expect(rig.h.undo).toEqual(snaps.slice(0, 3));
    expect(rig.h.redo).toEqual([]);
  });

  it('undo checkpoints first: an edit that was not saved yet is what the undo takes back', () => {
    const { rig, snaps } = grown(3);
    rig.edit(nthBoard(77));
    const unsaved = rig.snap();
    const r = rig.undo();
    rig.check();
    // The checkpoint pushed snaps[2]; undo popped it, so only the unsaved edit is undone.
    expect(r.before).toBe(unsaved);
    expect(r.returned).toBe(snaps[2]);
    expect(rig.h.undo).toEqual(snaps.slice(0, 2));
    expect(rig.h.redo).toEqual([unsaved]);
  });

  it('redo after an unsaved edit does nothing: the checkpoint clears redo first', () => {
    const { rig } = grown(4);
    rig.undo();
    expect(rig.h.redo.length).toBe(1);
    rig.edit(nthBoard(88));
    const r = rig.redo();
    rig.check();
    expect(r.returned).toBeNull();
    expect(rig.h.redo).toEqual([]);
  });

  it('undo, redo, then a new edit: the redo stack that is left is cleared', () => {
    const { rig, snaps } = grown(5);
    rig.undo();
    rig.undo();
    rig.redo();
    rig.check();
    expect(rig.h.redo).toEqual([snaps[4]]);
    rig.edit(nthBoard(99));
    rig.checkpoint();
    rig.check();
    expect(rig.h.redo).toEqual([]);
    // After undo, undo, redo the board was snaps[3]; the new edit pushed it.
    expect(rig.h.undo.at(-1)).toBe(snaps[3]);
    expect(rig.redo().returned).toBeNull();
  });

  it('a new push after undo clears redo', () => {
    const { rig } = grown(4);
    rig.undo();
    rig.undo();
    expect(rig.h.redo.length).toBe(2);
    rig.push(rig.h.snap as string);
    rig.check();
    expect(rig.h.redo).toEqual([]);
    expect(rig.redo().returned).toBeNull();
  });

  it('a remote change after undo clears redo as well', () => {
    const { rig } = grown(4);
    rig.undo();
    expect(rig.h.redo.length).toBe(1);
    rig.edit(nthBoard(66));
    rig.remote();
    rig.check();
    expect(rig.h.redo).toEqual([]);
  });

  it('walks a full 100-entry stack down to null and back', () => {
    const rig = startRig(hx(), nthBoard(0));
    for (let i = 1; i <= 100; i++) {
      rig.edit(nthBoard(i));
      rig.checkpoint();
    }
    expect(rig.h.undo.length).toBe(100);
    let n = 0;
    while (rig.undo().returned !== null) {
      n++;
      if (n % 25 === 0) rig.check(`undo ${n}`);
    }
    rig.check('bottom');
    expect(n).toBe(100);
    expect(rig.h.redo.length).toBe(100);
    n = 0;
    while (rig.redo().returned !== null) n++;
    rig.check('top');
    expect(n).toBe(100);
  });

  it('when the stack was capped, the oldest snapshot is gone for good', () => {
    const rig = startRig(hx(), nthBoard(0));
    const snaps = [rig.snap()];
    for (let i = 1; i <= 105; i++) {
      rig.edit(nthBoard(i));
      rig.checkpoint();
      snaps.push(rig.snap());
    }
    let last: string | null = null;
    for (;;) {
      const r = rig.undo().returned;
      if (r === null) break;
      last = r;
    }
    rig.check();
    expect(last).toBe(snaps[5]);
  });
});

describe('what v1 does before it reaches the stacks (the guards stay in features/history)', () => {
  const GUARDS: [string, string, unknown][] = [
    ['read-only', 'readOnly', true],
    ['not loaded', 'loaded', false],
    ['dragging a card', 'dragCardId', 'c1'],
    ['dragging a frame', 'frameDragId', 'f1'],
    ['resizing a card', 'resizingId', 'c1'],
    ['connecting', 'connecting', { from: 'c1' }],
  ];

  /** Runs v1's undo or redo with one flag set, on a history with an unsaved edit and redo entries; says whether anything moved. */
  function moved(kind: 'undo' | 'redo', flag: string | null, value: unknown): boolean {
    const { v1 } = hx();
    const { rig } = grown(4);
    rig.undo();
    rig.undo();
    // An unsaved edit: an unguarded call would checkpoint it, push, and clear redo.
    rig.edit(nthBoard(42));
    const read = (): string =>
      shape([v1.get('undoStack'), v1.get('redoStack'), v1.get('histSnap'), v1.get('histTimer')]);
    const before = read();
    if (flag) v1.set(flag, value);
    v1.fn[kind]();
    return read() !== before;
  }

  for (const kind of ['undo', 'redo'] as const) {
    it(`${kind} does move things when no guard is set (the control for the cases below)`, () => {
      expect(moved(kind, null, null)).toBe(true);
    });

    for (const [name, flag, value] of GUARDS) {
      it(`${kind} does nothing while ${name}, not even the checkpoint`, () => {
        expect(moved(kind, flag, value)).toBe(false);
      });
    }
  }

  it('restores links and frames, not only cards', () => {
    const rig = startRig(hx(), boardOf([cardAt('a', 0), cardAt('b', 300)]));
    const start = rig.snap();
    rig.edit(
      boardOf(
        [cardAt('a', 0), cardAt('b', 300)],
        [{ id: 'l', a: 'a', b: 'b', dir: 'both', as: 'right', bs: 'left' }],
        [{ id: 'f', title: 'F', x: 0, y: 0, w: 600, h: 300, cards: ['a'] }],
      ),
    );
    rig.checkpoint();
    const r = rig.undo();
    rig.check();
    expect(r.returned).toBe(start);
    expect(rig.snap()).toBe(start);
    expect(rig.redo().returned).not.toBeNull();
    rig.check();
  });
});

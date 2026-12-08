// resetHistory (the stacks of v1's histReset), histPush and HIST_MAX.
//
// v1:
//   histReset:  clearTimeout(histTimer); histTimer = null;
//               undoStack = []; redoStack = []; histSnap = snapState(); syncHistUI();
//   histPush(prev): undoStack.push(prev);
//                   if (undoStack.length > HIST_MAX) undoStack.shift();   // `if`, one shift
//                   redoStack = [];                                       // a new array, not emptied
// The `redoStack = []` is a replacement on purpose: undo() and redo() hold the
// old array in `keep` across histApply and put it back (see apply-snapshot.test.ts).
import { describe, expect, it } from 'vitest';
import { boardOf, cardAt, nthBoard, shape, unsidedLinkBoard, useHarness } from './helpers';
import { startRig } from './rig';
import { HIST_MAX, histPush, resetHistory, snapState, type HistoryState } from './subject';

const hx = useHarness();

const state = (undo: string[], redo: string[], snap: string | null): HistoryState => ({
  undo,
  redo,
  snap,
});

describe('HIST_MAX', () => {
  it('is 100, as in v1', () => {
    expect(HIST_MAX).toBe(100);
    expect(hx().v1.get('HIST_MAX')).toBe(100);
  });
});

describe('resetHistory', () => {
  it('gives empty stacks and the snapshot it is given', () => {
    const h = resetHistory('{"cards":[]}');
    expect(h.undo).toEqual([]);
    expect(h.redo).toEqual([]);
    expect(h.snap).toBe('{"cards":[]}');
    expect(Array.isArray(h.undo) && Array.isArray(h.redo)).toBe(true);
  });

  it('keeps an empty string as the snapshot (not null)', () => {
    expect(resetHistory('').snap).toBe('');
  });

  it('gives new arrays every time, so two histories never share a stack', () => {
    const a = resetHistory('a');
    const b = resetHistory('a');
    expect(a.undo).not.toBe(b.undo);
    expect(a.redo).not.toBe(b.redo);
    expect(a.undo).not.toBe(a.redo);
    a.undo.push('x');
    a.redo.push('y');
    expect(b.undo).toEqual([]);
    expect(b.redo).toEqual([]);
  });

  it('matches histReset on a board that was never edited', () => {
    const rig = startRig(hx(), nthBoard(1));
    rig.check('after start');
    expect(rig.h.undo).toEqual([]);
    expect(rig.h.redo).toEqual([]);
    expect(rig.h.snap).toBe(rig.snap());
  });

  it('matches histReset after a history had grown, with a timer pending and a different board', () => {
    const rig = startRig(hx(), nthBoard(1));
    for (let i = 2; i <= 6; i++) {
      rig.edit(nthBoard(i));
      rig.checkpoint();
    }
    rig.undo();
    rig.undo();
    rig.touch();
    expect(rig.h.undo.length).toBeGreaterThan(0);
    expect(rig.h.redo.length).toBeGreaterThan(0);
    // A new board is opened: the history starts again from its state.
    rig.edit(unsidedLinkBoard(50));
    rig.reset();
    rig.check('after reset');
    expect(rig.h.undo).toEqual([]);
    expect(rig.h.redo).toEqual([]);
    expect(rig.h.snap).toBe(rig.snap());
    // v1 cleared the pending checkpoint timer (the rig compares it too).
    expect(rig.v1.get('histTimer')).toBeNull();
  });

  it('is what snapState of the opened board says, for an empty and a messy board', () => {
    const rig = startRig(hx(), boardOf([]));
    for (const board of [boardOf([]), boardOf([cardAt('a', 1.5, 2.5, 'T')]), unsidedLinkBoard()]) {
      rig.edit(board);
      rig.reset();
      expect(rig.h).toEqual(state([], [], snapState(rig.v1.get('state'))));
    }
  });
});

describe('histPush', () => {
  it('appends to the undo stack and returns nothing', () => {
    const h = state(['a'], [], 's');
    expect(histPush(h, 'b')).toBeUndefined();
    expect(h.undo).toEqual(['a', 'b']);
    expect(h.snap).toBe('s');
  });

  it('does not merge equal entries or skip the empty string', () => {
    const rig = startRig(hx(), nthBoard(1));
    for (const prev of ['same', 'same', '', '', 'same']) {
      rig.push(prev);
      rig.check(JSON.stringify(prev));
    }
    expect(rig.h.undo).toEqual(['same', 'same', '', '', 'same']);
  });

  it('clears the redo stack', () => {
    const rig = startRig(hx(), nthBoard(1));
    rig.setHistory(['u1'], ['r1', 'r2'], 'cur');
    rig.push('p');
    rig.check();
    expect(rig.h.undo).toEqual(['u1', 'p']);
    expect(rig.h.redo).toEqual([]);
  });

  it('replaces the redo array and leaves the old one as it was (undo() and redo() rely on that)', () => {
    const { v1 } = hx();
    const rig = startRig(hx(), nthBoard(1));
    rig.setHistory([], ['r1', 'r2'], 'cur');
    const oldV1 = v1.get('redoStack') as string[];
    const oldNew = rig.h.redo;
    rig.push('p');
    // v1: a new array; the old one keeps its entries.
    expect(v1.get('redoStack')).not.toBe(oldV1);
    expect(shape(oldV1)).toBe(shape(['r1', 'r2']));
    // The new module must do the same, not empty the array in place.
    expect(rig.h.redo).not.toBe(oldNew);
    expect(oldNew).toEqual(['r1', 'r2']);
    expect(rig.h.redo).toEqual([]);
  });

  it('with an empty redo stack still leaves a redo array (a fresh one)', () => {
    const h = state([], [], 's');
    histPush(h, 'x');
    expect(h.redo).toEqual([]);
  });

  it('does not touch snap', () => {
    const rig = startRig(hx(), nthBoard(1));
    rig.setHistory([], [], 'cur');
    rig.push('p');
    expect(rig.h.snap).toBe('cur');
    rig.check();
  });
});

describe('histPush and the cap', () => {
  it('keeps 100 entries and drops the oldest at the 101st, step by step', () => {
    const rig = startRig(hx(), nthBoard(1));
    for (let i = 0; i < 130; i++) {
      rig.push(`s${i}`);
      rig.check(`push ${i}`);
      expect(rig.h.undo.length).toBe(Math.min(i + 1, 100));
    }
    expect(rig.h.undo[0]).toBe('s30');
    expect(rig.h.undo.at(-1)).toBe('s129');
  });

  it('shifts exactly at 101: the 100th push keeps everything, the 101st drops the first', () => {
    const rig = startRig(hx(), nthBoard(1));
    for (let i = 1; i <= 100; i++) rig.push(`s${i}`);
    expect(rig.h.undo.length).toBe(100);
    expect(rig.h.undo[0]).toBe('s1');
    rig.push('s101');
    expect(rig.h.undo.length).toBe(100);
    expect(rig.h.undo[0]).toBe('s2');
    expect(rig.h.undo.at(-1)).toBe('s101');
    rig.check();
  });

  it('clears redo at the cap too, in the same call that drops the oldest entry', () => {
    const rig = startRig(hx(), nthBoard(1));
    const full = Array.from({ length: 100 }, (_, i) => `s${i}`);
    rig.setHistory(full, ['r'], 'cur');
    rig.push('new');
    rig.check();
    expect(rig.h.undo[0]).toBe('s1');
    expect(rig.h.undo.at(-1)).toBe('new');
    expect(rig.h.redo).toEqual([]);
  });

  it('removes only one entry per push, even when the stack is already over the cap', () => {
    // v1 uses `if`, not `while`. A stack over 100 cannot be reached through
    // the app, so it is set directly.
    const rig = startRig(hx(), nthBoard(1));
    rig.setHistory(
      Array.from({ length: 105 }, (_, i) => `s${i}`),
      [],
      'cur',
    );
    rig.push('new');
    rig.check();
    expect(rig.h.undo.length).toBe(105);
    expect(rig.h.undo[0]).toBe('s1');
  });

  it('does not shift a stack of 99', () => {
    const rig = startRig(hx(), nthBoard(1));
    rig.setHistory(
      Array.from({ length: 99 }, (_, i) => `s${i}`),
      [],
      'cur',
    );
    rig.push('new');
    rig.check();
    expect(rig.h.undo.length).toBe(100);
    expect(rig.h.undo[0]).toBe('s0');
  });
});

// commit(h, cur): the shared body of v1's histCheckpoint and histRemote.
//
// v1 (both functions):
//   const cur = snapState();
//   if (histSnap !== null && cur !== histSnap) histPush(histSnap);   // push, cap, clear redo
//   histSnap = cur;
// histCheckpoint also does clearTimeout(histTimer); histTimer = null first.
// histRemote does not (see apply-snapshot.test.ts). Neither belongs to commit:
// timers are the feature's business.
//
// `cur` is always snapState() of v1's state, so the differential cases set
// v1's `state` and pass the new module the same snapshot text.
import { describe, expect, it } from 'vitest';
import { boardOf, cardAt, nthBoard, shape, unsidedLinkBoard, useHarness } from './helpers';
import { startRig } from './rig';
import { commit, type HistoryState } from './subject';

const hx = useHarness();

const state = (undo: string[], redo: string[], snap: string | null): HistoryState => ({
  undo,
  redo,
  snap,
});

describe('commit on plain strings', () => {
  it('pushes the old snapshot when the new one differs, clears redo, and keeps the new one', () => {
    const h = state(['a'], ['r'], 'b');
    expect(commit(h, 'c')).toBeUndefined();
    expect(h).toEqual(state(['a', 'b'], [], 'c'));
  });

  it('does nothing but keep the snapshot when nothing changed, redo included', () => {
    const redo = ['r'];
    const h = state(['a'], redo, 'b');
    commit(h, 'b');
    expect(h).toEqual(state(['a'], ['r'], 'b'));
    expect(h.redo).toBe(redo);
  });

  it('sets the snapshot without a push when there was none before (null)', () => {
    const h = state([], ['r'], null);
    commit(h, 'b');
    expect(h).toEqual(state([], ['r'], 'b'));
  });

  it('pushes the empty string: only null means "no snapshot"', () => {
    const h = state([], [], '');
    commit(h, 'b');
    expect(h).toEqual(state([''], [], 'b'));
  });

  it('compares the texts exactly: case, spacing and an equal-looking text all count', () => {
    const h = state([], [], '{"a":1}');
    commit(h, '{"a": 1}');
    expect(h.undo).toEqual(['{"a":1}']);
    commit(h, '{"a": 1}');
    expect(h.undo).toEqual(['{"a":1}']);
  });

  it('applies the cap through the push: 100 entries stay 100', () => {
    const full = Array.from({ length: 100 }, (_, i) => `s${i}`);
    const h = state(full, ['r'], 'cur');
    commit(h, 'next');
    expect(h.undo.length).toBe(100);
    expect(h.undo[0]).toBe('s1');
    expect(h.undo.at(-1)).toBe('cur');
    expect(h.redo).toEqual([]);
    expect(h.snap).toBe('next');
  });

  it('is idempotent: a second commit of the same text changes nothing', () => {
    for (const cur of ['x', '', 'same-as-before']) {
      const h = state(['u'], ['r'], 'same-as-before');
      commit(h, cur);
      const after = JSON.stringify(h);
      commit(h, cur);
      expect(JSON.stringify(h), cur).toBe(after);
    }
  });

  it('replaces the redo array when it pushes, and leaves the old one as it was', () => {
    const redo = ['r1', 'r2'];
    const h = state([], redo, 'a');
    commit(h, 'b');
    expect(h.redo).not.toBe(redo);
    expect(redo).toEqual(['r1', 'r2']);
  });
});

describe('commit against histCheckpoint and histRemote', () => {
  it('first checkpoint after a change pushes the reset snapshot', () => {
    const rig = startRig(hx(), nthBoard(1));
    const start = rig.snap();
    rig.edit(nthBoard(2));
    rig.checkpoint();
    rig.check();
    expect(rig.h.undo).toEqual([start]);
    expect(rig.h.snap).toBe(rig.snap());
  });

  it('a checkpoint with nothing changed leaves the stacks and the snapshot alone', () => {
    const rig = startRig(hx(), nthBoard(1));
    rig.checkpoint();
    rig.checkpoint();
    rig.check();
    expect(rig.h.undo).toEqual([]);
  });

  it('a checkpoint with nothing changed keeps redo, and the very same array', () => {
    const { v1 } = hx();
    const rig = startRig(hx(), nthBoard(1));
    rig.setHistory(['u'], ['r'], rig.snap());
    const redoV1 = v1.get('redoStack');
    const redoNew = rig.h.redo;
    rig.checkpoint();
    rig.check();
    expect(v1.get('redoStack')).toBe(redoV1);
    expect(rig.h.redo).toBe(redoNew);
    expect(rig.h.redo).toEqual(['r']);
  });

  it('a remote commit with nothing changed behaves the same', () => {
    const rig = startRig(hx(), nthBoard(1));
    rig.setHistory(['u'], ['r'], rig.snap());
    rig.remote();
    rig.check();
    expect(rig.h.redo).toEqual(['r']);
    expect(rig.h.undo).toEqual(['u']);
  });

  it('a checkpoint after a change pushes the old snapshot and clears redo', () => {
    const rig = startRig(hx(), nthBoard(1));
    const old = rig.snap();
    rig.setHistory(['u'], ['r1', 'r2'], old);
    rig.edit(nthBoard(9));
    rig.checkpoint();
    rig.check();
    expect(rig.h.undo).toEqual(['u', old]);
    expect(rig.h.redo).toEqual([]);
    expect(rig.h.snap).toBe(rig.snap());
  });

  it('a remote commit after a change does the same (it is the same rule)', () => {
    const rig = startRig(hx(), nthBoard(1));
    const old = rig.snap();
    rig.setHistory(['u'], ['r1'], old);
    rig.edit(nthBoard(9));
    rig.remote();
    rig.check();
    expect(rig.h.undo).toEqual(['u', old]);
    expect(rig.h.redo).toEqual([]);
  });

  it('with no snapshot (null) it only records one: nothing is pushed and redo stays', () => {
    for (const kind of ['checkpoint', 'remote'] as const) {
      const rig = startRig(hx(), nthBoard(1));
      rig.setHistory(['u'], ['r'], null);
      rig.edit(nthBoard(5));
      rig[kind]();
      rig.check(kind);
      expect(rig.h.undo).toEqual(['u']);
      expect(rig.h.redo).toEqual(['r']);
      expect(rig.h.snap).toBe(rig.snap());
    }
  });

  it('an empty-string snapshot is pushed, not skipped', () => {
    const rig = startRig(hx(), nthBoard(1));
    rig.setHistory([], [], '');
    rig.checkpoint();
    rig.check();
    expect(rig.h.undo).toEqual(['']);
    expect(rig.h.snap).toBe(rig.snap());
  });

  it('a change that clean() makes invisible is no change: junk fields do not push', () => {
    const rig = startRig(hx(), nthBoard(1));
    const start = rig.snap();
    // snapState drops what clean() drops, so this edit has the same snapshot.
    rig.editRaw({ cards: [{ id: 'c1', x: 1, junk: true }], name: 'renamed', createdAt: 99 });
    expect(rig.snap()).toBe(start);
    rig.checkpoint();
    rig.check();
    expect(rig.h.undo).toEqual([]);
  });

  it('a change only in the part of the board that a render fills in still counts after the render', () => {
    // Before v1 renders, the link has no sides; after, it has: the snapshot
    // text differs although the user changed nothing (v1-map T9).
    const rig = startRig(hx(), unsidedLinkBoard());
    const before = rig.snap();
    rig.v1.fn.syncAll();
    const after = rig.snap();
    expect(after).not.toBe(before);
    rig.checkpoint();
    rig.check();
    expect(rig.h.undo).toEqual([before]);
  });

  it('pushes through the cap when commits differ 101 times', () => {
    const rig = startRig(hx(), nthBoard(0));
    const seen: string[] = [rig.snap()];
    for (let i = 1; i <= 101; i++) {
      rig.edit(nthBoard(i));
      rig.checkpoint();
      seen.push(rig.snap());
      rig.check(`commit ${i}`);
    }
    expect(rig.h.undo.length).toBe(100);
    // 101 pushes of seen[0..100]; the first fell off.
    expect(rig.h.undo[0]).toBe(seen[1]);
    expect(rig.h.undo.at(-1)).toBe(seen[100]);
    expect(rig.h.snap).toBe(seen[101]);
  });

  it('keeps the card order and content of the snapshot it pushes (a text, not a reference)', () => {
    const rig = startRig(hx(), boardOf([cardAt('a', 1), cardAt('b', 2)]));
    const start = rig.snap();
    rig.edit(boardOf([cardAt('b', 2), cardAt('a', 1)]));
    rig.checkpoint();
    expect(shape(rig.h.undo)).toBe(shape([start]));
    rig.check();
  });
});

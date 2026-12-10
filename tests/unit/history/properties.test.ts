// Properties of the history rules, stated as intent: what undo and redo
// promise, whatever the sequence. Some run on plain strings (the pure cores
// do not care what a snapshot is); the round trip runs on boards.
import { describe, expect, it } from 'vitest';
import { useSnapshot } from '../shared/snapshot';
import { editBoard, genSmallBoard, makeRng, type Rng } from './helpers';
import { startRig } from './rig';
import {
  commit,
  histPush,
  HIST_MAX,
  redoStep,
  resetHistory,
  undoStep,
  type HistoryState,
} from './subject';

const snap = useSnapshot();

const word = (rng: Rng): string => 's' + rng.int(6);

const clone = (h: HistoryState): HistoryState => ({
  undo: [...h.undo],
  redo: [...h.redo],
  snap: h.snap,
});

/** A history of random small texts, with every stack length the caps allow. */
function randomHistory(rng: Rng): HistoryState {
  const n = rng.chance(0.1) ? HIST_MAX : rng.int(8);
  const m = rng.int(6);
  return {
    undo: Array.from({ length: n }, () => word(rng)),
    redo: Array.from({ length: m }, () => word(rng)),
    snap: rng.chance(0.1) ? null : word(rng),
  };
}

describe('properties on plain strings', () => {
  it('commit leaves snap equal to the text it was given, and adds at most one undo entry', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rng = makeRng(seed);
      const h = randomHistory(rng);
      const before = h.undo.length;
      const cur = word(rng);
      commit(h, cur);
      expect(h.snap, `seed ${seed}`).toBe(cur);
      expect(h.undo.length - before, `seed ${seed}`).toBeLessThanOrEqual(1);
      expect(h.undo.length, `seed ${seed}`).toBeLessThanOrEqual(Math.max(before, HIST_MAX));
    }
  });

  it('commit twice with the same text is the same as once', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rng = makeRng(seed);
      const once = randomHistory(rng);
      const cur = word(rng);
      commit(once, cur);
      const twice = clone(once);
      commit(twice, cur);
      expect(twice, `seed ${seed}`).toEqual(once);
    }
  });

  it('commit changes redo only when it pushes, and then it clears it', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rng = makeRng(seed);
      const h = randomHistory(rng);
      const redo = [...h.redo];
      const cur = rng.chance(0.4) && h.snap !== null ? h.snap : word(rng);
      const willPush = h.snap !== null && cur !== h.snap;
      commit(h, cur);
      expect(h.redo, `seed ${seed}`).toEqual(willPush ? [] : redo);
    }
  });

  it('a push always empties redo and puts the entry last', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rng = makeRng(seed);
      const h = randomHistory(rng);
      const entry = word(rng);
      histPush(h, entry);
      expect(h.redo, `seed ${seed}`).toEqual([]);
      expect(h.undo.at(-1), `seed ${seed}`).toBe(entry);
      expect(h.undo.length, `seed ${seed}`).toBeLessThanOrEqual(Math.max(HIST_MAX, 8));
    }
  });

  it('undoStep and redoStep keep the total of undo and redo entries; a step that finds nothing changes nothing', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rng = makeRng(seed);
      const h = randomHistory(rng);
      // v1 always has a snapshot by the time it undoes (the checkpoint sets one).
      h.snap ??= word(rng);
      for (let i = 0; i < 12; i++) {
        const before = clone(h);
        const total = h.undo.length + h.redo.length;
        const useUndo = rng.chance(0.5);
        const got = useUndo ? undoStep(h) : redoStep(h);
        const stack = useUndo ? before.undo : before.redo;
        expect(got === null, `seed ${seed}: null exactly when the stack is empty`).toBe(
          stack.length === 0,
        );
        expect(h.undo.length + h.redo.length, `seed ${seed}`).toBe(total);
        if (got === null) expect(h, `seed ${seed}`).toEqual(before);
        else expect(got, `seed ${seed}`).toBe(stack.at(-1));
        // The caller sets snap to what it applied, as features/history does.
        if (got !== null) h.snap = got;
      }
    }
  });

  it('undo followed by redo gives the history back when applying changes nothing', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rng = makeRng(seed);
      const h = randomHistory(rng);
      if (h.snap === null || h.undo.length === 0) continue;
      const original = clone(h);
      const prev = undoStep(h);
      expect(prev).not.toBeNull();
      h.snap = prev; // the applied text is what the board holds afterwards
      const next = redoStep(h);
      h.snap = next;
      expect(next, `seed ${seed}`).toBe(original.snap);
      expect(h, `seed ${seed}`).toEqual(original);
    }
  });

  it('resetHistory forgets everything and keeps only the snapshot', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const s = word(makeRng(seed));
      expect(resetHistory(s)).toEqual({ undo: [], redo: [], snap: s });
    }
  });
});

describe('properties on boards', () => {
  it(
    'redo after undo returns exactly the board the undo left, in 150 random histories',
    { timeout: 120_000 },
    () => {
      for (let seed = 1; seed <= 150; seed++) {
        const rng = makeRng(10_000 + seed);
        const rig = startRig(snap, genSmallBoard(rng), { compact: true });
        const steps = 2 + rng.int(8);
        for (let i = 0; i < steps; i++) {
          rig.edit(editBoard(rng, rig.plain()));
          if (rng.chance(0.7)) rig.checkpoint();
        }
        const u = rig.undo();
        rig.check(`seed ${seed} undo`);
        if (u.returned === null) continue;
        const r = rig.redo();
        rig.check(`seed ${seed} redo`);
        expect(r.returned, `seed ${seed}`).toBe(u.before);
      }
    },
  );

  it(
    'undoing everything walks the stack to empty and loses no entry, in 150 random histories',
    { timeout: 120_000 },
    () => {
      for (let seed = 1; seed <= 150; seed++) {
        const rng = makeRng(20_000 + seed);
        const rig = startRig(snap, genSmallBoard(rng), { compact: true });
        for (let i = 0; i < 2 + rng.int(10); i++) {
          rig.edit(editBoard(rng, rig.plain()));
          rig.checkpoint();
        }
        const first = rig.h.undo[0];
        const total = rig.h.undo.length + rig.h.redo.length;
        while (rig.undo().returned !== null) {
          expect(rig.h.undo.length + rig.h.redo.length, `seed ${seed}`).toBe(total);
          if (rig.h.undo.length) expect(rig.h.undo[0], `seed ${seed}`).toBe(first);
        }
        rig.check(`seed ${seed}`);
        expect(rig.h.undo).toEqual([]);
      }
    },
  );
});

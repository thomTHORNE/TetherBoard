// What happens around applying a snapshot, which features/history has to do
// and the pure cores have to allow. Three risks from modules.md section 3.5:
//
// 1. T9 (v1-map): histApply ends with `histSnap = snapState()` taken AFTER
//    syncAll, and rendering changes the board (renderLinks fills missing link
//    sides, renderFrames rewrites frame boxes from the DOM). So histSnap can
//    differ from the string that was just applied.
//    => features/history must RECOMPUTE h.snap = snapState(state) after it
//    has rendered the snapshot, and must NOT reuse the string undoStep or
//    redoStep returned. Reusing it makes the next checkpoint see a change that
//    is not one: it pushes a bogus entry and wipes the redo stack.
//
// 2. `const keep = redoStack; histApply(prev); redoStack = keep;` (v1 2446-2448).
//    Anything inside histApply that calls histPush (v1 clears redo there)
//    must not lose the redo entries. That works only because histPush
//    REPLACES the redo array instead of emptying it, so `keep` still holds
//    the entries. => features/history must keep the array and put it back
//    (`h.redo = keep`), and histPush must replace, not empty (also pinned in
//    reset-push.test.ts).
//
// 3. histRemote, unlike histCheckpoint, does not clear the pending 500 ms
//    checkpoint timer. => features/history must clear the timer in its
//    checkpoint wrapper only, never in its remote wrapper. A timer that is
//    still armed fires later and commits whatever changed since.
import { describe, expect, it } from 'vitest';
import { boardOf, cardAt, nthBoard, unsidedLinkBoard, useHarness } from './helpers';
import { startRig, type Rig } from './rig';
import { commit, histPush, type HistoryState } from './subject';

const hx = useHarness();

/** A rig with three snapshots of a board holding a link without sides; the last two are checkpointed before any render. */
function withUnsidedLink(): { rig: Rig; s0: string; s1: string; s2: string } {
  const rig = startRig(hx(), unsidedLinkBoard(0));
  const s0 = rig.snap();
  rig.edit(unsidedLinkBoard(10));
  rig.checkpoint();
  const s1 = rig.snap();
  rig.edit(unsidedLinkBoard(20));
  rig.checkpoint();
  const s2 = rig.snap();
  return { rig, s0, s1, s2 };
}

const copy = (h: HistoryState): HistoryState => ({
  undo: [...h.undo],
  redo: [...h.redo],
  snap: h.snap,
});

describe('T9: histSnap after an apply is recomputed, not the applied string', () => {
  it('differs from the applied string when the render fills in what the snapshot lacked', () => {
    const { rig, s1, s2 } = withUnsidedLink();
    expect(s1).not.toContain('"as"');
    const r = rig.undo();
    rig.check();
    expect(r.returned).toBe(s1);
    expect(r.applied).toBe(s1);
    // v1 rendered the applied board: the link now has sides, so the text changed.
    expect(r.after).not.toBe(s1);
    expect(r.after).toContain('"as"');
    expect(rig.h.snap).toBe(r.after);
    expect(rig.h.redo).toEqual([s2]);
  });

  it('is the same string when the render changes nothing', () => {
    const rig = startRig(hx(), nthBoard(1));
    rig.edit(nthBoard(2));
    rig.checkpoint();
    const r = rig.undo();
    rig.check();
    expect(r.after).toBe(r.returned);
  });

  it('can differ for a frame too (renderFrames rewrites its box)', () => {
    const rig = startRig(
      hx(),
      boardOf(
        [cardAt('a', 0), cardAt('b', 700, 400)],
        [],
        [{ id: 'f', title: '', x: 0, y: 0, w: 900, h: 600, cards: ['a'] }],
      ),
    );
    rig.edit(
      boardOf(
        [cardAt('a', 5), cardAt('b', 700, 400)],
        [],
        [{ id: 'f', title: '', x: 0, y: 0, w: 900, h: 600, cards: ['a'] }],
      ),
    );
    rig.checkpoint();
    const r = rig.undo();
    rig.check();
    expect(r.after).not.toBe(r.returned);
  });

  it('shows in the next checkpoint: v1 changes nothing, reusing the applied string would clear redo', () => {
    const { rig, s2 } = withUnsidedLink();
    const r = rig.undo();
    expect(r.after).not.toBe(r.returned);
    const undoBefore = [...rig.h.undo];

    // What a feature that reused the applied string would do: its snap is stale ...
    const stale = copy(rig.h);
    stale.snap = r.returned;
    commit(stale, rig.snap());
    // ... so the next commit sees a change that is not one, pushes it, and wipes redo.
    expect(stale.undo).toEqual([...undoBefore, r.returned]);
    expect(stale.redo).toEqual([]);

    // v1 and the recomputed snap: nothing to commit, redo survives.
    rig.checkpoint();
    rig.remote();
    rig.check();
    expect(rig.h.undo).toEqual(undoBefore);
    expect(rig.h.redo).toEqual([s2]);
  });

  it('shows in redo: the entry v1 parks on the undo stack is the recomputed text', () => {
    const { rig, s1, s2 } = withUnsidedLink();
    const u = rig.undo();
    const r = rig.redo();
    rig.check();
    expect(r.returned).toBe(s2);
    // undo pushed the then-current snap; it is the recomputed one, not s1.
    expect(rig.h.undo.at(-1)).toBe(u.after);
    expect(rig.h.undo.at(-1)).not.toBe(s1);
  });

  it('keeps happening on every undo and redo of a longer walk', () => {
    const { rig } = withUnsidedLink();
    rig.edit(unsidedLinkBoard(30));
    rig.checkpoint();
    let differ = 0;
    for (const step of ['undo', 'undo', 'redo', 'undo', 'redo', 'redo'] as const) {
      const r = rig[step]();
      rig.check(step);
      if (r.returned !== null && r.returned !== r.after) differ++;
    }
    expect(differ).toBeGreaterThan(0);
  });
});

describe('keep = redoStack: the redo entries survive a histPush inside histApply', () => {
  /** Focuses an element whose blur handler calls v1's histPush, as a stand-in for anything inside histApply that records history. */
  function reenter(rig: Rig): () => void {
    const doc = rig.v1.window.document;
    const input = doc.createElement('input');
    doc.body.appendChild(input);
    input.addEventListener('blur', () => {
      rig.v1.fn.histPush('reentrant');
    });
    input.focus();
    expect(doc.activeElement).toBe(input);
    return () => input.remove();
  }

  it('undo: v1 puts the old redo array back, so redo keeps its entries', () => {
    const { rig, s2 } = withUnsidedLink();
    const done = reenter(rig);
    let duringRedo: string[] | null = null;
    let keepSeen: string[] | null = null;
    const r = rig.undo(() => {
      // The new side's equivalent of what happened inside histApply.
      keepSeen = rig.h.redo;
      histPush(rig.h, 'reentrant');
      duringRedo = rig.h.redo;
    });
    done();
    rig.check();
    expect(r.returned).not.toBeNull();
    // The push really ran inside the apply, and cleared redo there ...
    expect(duringRedo).toEqual([]);
    expect(duringRedo).not.toBe(keepSeen);
    // ... and the restore brought the entries back.
    expect(rig.h.redo).toEqual([s2]);
    expect(rig.h.undo.at(-1)).toBe('reentrant');
    expect(rig.v1.get('redoStack')).toHaveLength(1);
  });

  it('redo: the same restore', () => {
    const { rig } = withUnsidedLink();
    rig.undo();
    rig.undo();
    expect(rig.h.redo).toHaveLength(2);
    const done = reenter(rig);
    const r = rig.redo(() => {
      histPush(rig.h, 'reentrant');
    });
    done();
    rig.check();
    expect(r.returned).not.toBeNull();
    expect(rig.h.redo).toHaveLength(1);
    expect(rig.h.undo.at(-1)).toBe('reentrant');
  });

  it('without the restore the redo entries would be gone (what keep is for)', () => {
    const { rig } = withUnsidedLink();
    const done = reenter(rig);
    const r = rig.undo();
    done();
    // The rig restored `keep` as v1 does. A feature that forgot to would have this:
    const forgot = copy(rig.h);
    histPush(forgot, 'reentrant');
    expect(r.returned).not.toBeNull();
    expect(forgot.redo).toEqual([]);
    expect(rig.h.redo).not.toEqual([]);
  });
});

describe('histRemote does not clear the pending checkpoint timer', () => {
  it('leaves the timer armed after pushing; histCheckpoint clears it', () => {
    const rig = startRig(hx(), nthBoard(1));
    rig.touch();
    expect(rig.v1.get('histTimer')).not.toBeNull();
    rig.edit(nthBoard(2));
    rig.remote();
    rig.check('after remote');
    expect(rig.v1.get('histTimer')).not.toBeNull();
    expect(rig.h.undo).toHaveLength(1);

    rig.edit(nthBoard(3));
    rig.checkpoint();
    rig.check('after checkpoint');
    expect(rig.v1.get('histTimer')).toBeNull();
  });

  it('leaves it armed even when the remote body changed nothing', () => {
    const rig = startRig(hx(), nthBoard(1));
    rig.touch();
    rig.remote();
    rig.check();
    expect(rig.v1.get('histTimer')).not.toBeNull();
    expect(rig.h.undo).toEqual([]);
  });

  it('the timer that survived fires later and commits what changed since the remote body', async () => {
    const rig = startRig(hx(), nthBoard(1));
    const s1 = rig.snap();
    rig.touch();
    await rig.advance(200);
    rig.edit(nthBoard(2));
    const s2 = rig.snap();
    rig.remote();
    expect(rig.h.undo).toEqual([s1]);
    // A local edit after the remote body, before the timer is due.
    rig.edit(nthBoard(3));
    await rig.advance(299);
    rig.check('just before the timer');
    expect(rig.h.undo).toEqual([s1]);
    await rig.advance(1);
    rig.check('timer fired');
    expect(rig.v1.get('histTimer')).toBeNull();
    expect(rig.h.undo).toEqual([s1, s2]);
    expect(rig.h.snap).toBe(rig.snap());
  });

  it('after a checkpoint the timer is gone: nothing fires later', async () => {
    const rig = startRig(hx(), nthBoard(1));
    rig.touch();
    rig.edit(nthBoard(2));
    rig.checkpoint();
    rig.edit(nthBoard(3));
    await rig.advance(1000);
    rig.check();
    expect(rig.h.undo).toHaveLength(1);
    expect(rig.h.snap).not.toBe(rig.snap());
  });

  it('a touch again re-arms the timer from the new time (the old one is replaced)', async () => {
    const rig = startRig(hx(), nthBoard(1));
    rig.touch();
    await rig.advance(400);
    rig.edit(nthBoard(2));
    rig.touch();
    await rig.advance(400);
    rig.check('old timer would have fired');
    expect(rig.h.undo).toEqual([]);
    await rig.advance(100);
    rig.check('new timer fired');
    expect(rig.h.undo).toHaveLength(1);
  });
});

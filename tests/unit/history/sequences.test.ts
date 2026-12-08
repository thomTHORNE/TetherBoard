// Seeded random sequences of edits, checkpoints, remote snapshots, undos and
// redos, replayed step by step on v1 and on the new module, plus properties
// that hold for every sequence.
//
// Each step is one of the operations v1's UI produces:
//   edit        the user changes the board (no history call yet)
//   checkpoint  histCheckpoint (the 500 ms timer, or the start of undo/redo)
//   remote      histRemote (another viewer's body arrived)
//   undo, redo  the toolbar buttons
//   push        histPush with a valid snapshot
//   burst       many pushes at once (reaches the HIST_MAX cap)
//   reset       histReset (a board was opened)
//   touch       histTouch: arms the 500 ms timer
//   advance     moves the clock; a due timer runs histCheckpoint
//   forget      histSnap = null (before the first board opens)
//   revert      an edit that returns the board to an earlier snapshot
// After every step the three values and the timer are compared.
import { describe, expect, it } from 'vitest';
import {
  editBoard,
  genSmallBoard,
  makeRng,
  useHarness,
  v1Board,
  type Harness,
  type Rng,
} from './helpers';
import { startRig, type Rig } from './rig';
import { HIST_MAX, snapState } from './subject';

const hx = useHarness();

type Stats = Record<string, number>;

const bump = (stats: Stats, key: string): void => {
  stats[key] = (stats[key] ?? 0) + 1;
};

/** A valid snapshot text of a board other than the current one. */
const otherSnap = (h: Harness, rig: Rig, rng: Rng): string =>
  snapState(v1Board(h.v1, editBoard(rng, rig.plain())));

/** Runs one random sequence, checking after every step, and counts what it did in `stats`. */
async function runSequence(h: Harness, seed: number, stats: Stats): Promise<void> {
  const rng = makeRng(seed);
  const rig = startRig(h, genSmallBoard(rng));
  const known: string[] = [rig.snap()];
  const steps = 8 + rng.int(40);
  for (let i = 0; i < steps; i++) {
    const roll = rng.next();
    const label = `seed ${seed} step ${i}`;
    if (roll < 0.28) {
      rig.edit(editBoard(rng, rig.plain()));
      bump(stats, 'edit');
    } else if (roll < 0.4) {
      const before = rig.h.snap;
      const changed = before !== null && rig.snap() !== before;
      bump(stats, before === null ? 'commitNullSnap' : changed ? 'commitDiff' : 'commitSame');
      if (changed && rig.h.redo.length) bump(stats, 'commitClearsRedo');
      rig.checkpoint();
      known.push(rig.snap());
    } else if (roll < 0.47) {
      const before = rig.h.snap;
      const changed = before !== null && rig.snap() !== before;
      bump(stats, before === null ? 'remoteNullSnap' : changed ? 'remoteDiff' : 'remoteSame');
      rig.remote();
      known.push(rig.snap());
    } else if (roll < 0.63) {
      const r = rig.undo();
      bump(stats, r.returned === null ? 'undoNull' : 'undo');
      if (r.returned !== null && r.returned !== r.after) bump(stats, 'appliedDiffersFromSnap');
    } else if (roll < 0.73) {
      const r = rig.redo();
      bump(stats, r.returned === null ? 'redoNull' : 'redo');
      if (r.returned !== null && r.returned !== r.after) bump(stats, 'appliedDiffersFromSnap');
    } else if (roll < 0.77) {
      if (rig.h.undo.length === HIST_MAX) bump(stats, 'pushShifts');
      if (rig.h.redo.length) bump(stats, 'pushClearsRedo');
      rig.push(otherSnap(h, rig, rng));
    } else if (roll < 0.79) {
      const n = 20 + rng.int(100);
      for (let k = 0; k < n; k++) {
        if (rig.h.undo.length === HIST_MAX) bump(stats, 'pushShifts');
        rig.push(otherSnap(h, rig, rng));
      }
      bump(stats, 'burst');
    } else if (roll < 0.81) {
      rig.reset();
      bump(stats, 'reset');
    } else if (roll < 0.89) {
      rig.touch();
      bump(stats, 'touch');
    } else if (roll < 0.97) {
      const armed = h.v1.get('histTimer') !== null;
      await rig.advance(rng.pick([1, 250, 499, 500, 501, 1000]));
      bump(stats, armed ? 'advanceWithTimer' : 'advanceNoTimer');
      if (armed && h.v1.get('histTimer') === null) bump(stats, 'timerFired');
      if (armed && h.v1.get('histTimer') !== null) bump(stats, 'timerStillArmed');
    } else if (roll < 0.98) {
      rig.forget();
      bump(stats, 'forget');
    } else {
      rig.edit(JSON.parse(rng.pick(known)));
      bump(stats, 'revert');
    }
    rig.check(label);
    // The stack never grows past the cap.
    expect(rig.h.undo.length, `${label}: undo stack length`).toBeLessThanOrEqual(HIST_MAX);
  }
}

/** Every kind of step the corpus must have reached, so a generator change that stops reaching one fails here. */
const MUST_REACH = [
  'edit',
  'commitSame',
  'commitDiff',
  'commitNullSnap',
  'commitClearsRedo',
  'remoteSame',
  'remoteDiff',
  'remoteNullSnap',
  'undo',
  'undoNull',
  'redo',
  'redoNull',
  'appliedDiffersFromSnap',
  'pushShifts',
  'pushClearsRedo',
  'burst',
  'reset',
  'touch',
  'advanceWithTimer',
  'advanceNoTimer',
  'timerFired',
  'timerStillArmed',
  'forget',
  'revert',
];

// Each test drives a hundred sequences through v1's render (happy-dom), which is slow.
const SLOW = 120_000;

describe('random sequences, step by step against v1', () => {
  const stats: Stats = {};
  for (const [from, to] of [
    [1, 100],
    [101, 200],
    [201, 300],
  ] as const) {
    it(`seeds ${from} to ${to} agree after every step`, { timeout: SLOW }, async () => {
      for (let seed = from; seed <= to; seed++) await runSequence(hx(), seed, stats);
    });
  }

  it('the 300 sequences reached every kind of step', () => {
    for (const key of MUST_REACH) {
      expect(stats[key] ?? 0, `never reached: ${key}`).toBeGreaterThan(0);
    }
  });
});

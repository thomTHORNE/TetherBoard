// The rig: drives v1's real history functions through the oracle and replays
// the same step on a HistoryState with the new module's pure cores, then
// compares v1's `undoStack`, `redoStack` and `histSnap` with `h.undo`,
// `h.redo` and `h.snap`.
//
// How v1's functions map onto the new module (modules.md section 3.5):
//   histReset                 -> resetHistory(snapState(state))
//   histPush(prev)            -> histPush(h, prev)
//   histCheckpoint, histRemote-> commit(h, snapState(state))
//   undo / redo               -> commit, then undoStep / redoStep, then what
//                                features/history does around histApply:
//                                  keep = h.redo; ...apply...; h.redo = keep;
//                                  h.snap = snapState(state)  (recomputed)
// The `state` the new side snapshots is v1's own, so both sides see the same board.
import { expect } from 'vitest';
import type { V1Oracle } from '../../support/v1-oracle';
import { readyV1, shape, v1Board, type Harness, type PlainBoard } from './helpers';
import {
  commit,
  histPush,
  redoStep,
  resetHistory,
  snapState,
  undoStep,
  type HistoryState,
} from './subject';

/** What one undo or redo did. */
export type Applied = {
  /** What undoStep/redoStep returned: the snapshot to apply, null for nothing. */
  returned: string | null;
  /** The text v1 handed to JSON.parse in histApply, null when it applied nothing. */
  applied: string | null;
  /** snapState() just before the call: what the checkpoint at the start of undo/redo saw. */
  before: string;
  /** v1's histSnap after the call: snapState() taken after v1 had rendered the applied snapshot. */
  after: string;
};

export type Rig = {
  readonly v1: V1Oracle;
  /** The new module's history, kept in step with v1's. Replaced by reset(). */
  readonly h: HistoryState;
  /** Gives v1 a new board (made by v1's clean()) and records nothing: an edit before its checkpoint. */
  edit(board: PlainBoard): void;
  /** Gives v1 any value as `state`, as it is. */
  editRaw(board: unknown): void;
  /** v1's current board as plain data. */
  plain(): PlainBoard;
  /** snapState of v1's current state, by the new module. */
  snap(): string;
  checkpoint(): void;
  remote(): void;
  push(prev: string): void;
  reset(): void;
  /** v1's histTouch: arms the 500 ms checkpoint timer. */
  touch(): void;
  /** Moves v1's clock; a checkpoint timer that falls due runs histCheckpoint, and the new side commits. */
  advance(ms: number): Promise<void>;
  /** Forgets the last checkpoint (histSnap = null), as before the first board opens. */
  forget(): void;
  /** Writes the three history values into v1 and into h (copies of the arrays). */
  setHistory(undo: readonly string[], redo: readonly string[], snap: string | null): void;
  /** v1's undo(); `during` runs on the new side where v1's histApply runs (between the stack move and the snap recompute). */
  undo(during?: () => void): Applied;
  redo(during?: () => void): Applied;
  /** Fails unless v1's stacks, snapshot and timer equal the new side's. */
  check(label?: string): void;
};

/** Starts v1 ready for undo/redo with `board` as its state and an empty history, and the new side in step. */
export function startRig(hx: Harness, board: PlainBoard): Rig {
  const { v1, parsed } = hx;
  readyV1(v1, v1Board(v1, board));
  v1.fn.histReset();
  let h: HistoryState = resetHistory(snapState(v1.get('state')));
  // When v1's checkpoint timer is due (null: no timer). histRemote leaves it armed.
  let timerDue: number | null = null;

  const snap = (): string => snapState(v1.get('state'));

  function check(label = ''): void {
    const tag = label ? `${label}: ` : '';
    expect(shape(v1.get('undoStack')), `${tag}undo stack`).toBe(shape(h.undo));
    expect(shape(v1.get('redoStack')), `${tag}redo stack`).toBe(shape(h.redo));
    expect(shape(v1.get('histSnap')), `${tag}histSnap`).toBe(shape(h.snap));
    expect(v1.get('histTimer') !== null, `${tag}checkpoint timer pending`).toBe(timerDue !== null);
    expect(snap(), `${tag}snapState`).toBe(v1.fn.snapState());
    expect(v1.errors, `${tag}errors in v1`).toEqual([]);
  }

  function step(kind: 'undo' | 'redo', during?: () => void): Applied {
    const before = snap();
    parsed.length = 0;
    v1.fn[kind]();
    const applied = parsed[0] ?? null;
    // histCheckpoint, the first thing undo and redo do, clears the timer.
    timerDue = null;
    commit(h, before);
    const returned = kind === 'undo' ? undoStep(h) : redoStep(h);
    if (returned !== null) {
      const keep = h.redo;
      during?.();
      h.redo = keep;
      h.snap = snap();
    }
    expect(applied, `${kind}: the snapshot v1 applied`).toBe(returned);
    return { returned, applied, before, after: v1.get('histSnap') as string };
  }

  const rig: Rig = {
    v1,
    get h() {
      return h;
    },
    edit: (b) => v1.set('state', v1Board(v1, b)),
    editRaw: (b) => v1.set('state', b),
    plain: () => JSON.parse(snap()) as PlainBoard,
    snap,
    checkpoint() {
      v1.fn.histCheckpoint();
      timerDue = null;
      commit(h, snap());
    },
    remote() {
      v1.fn.histRemote();
      commit(h, snap());
    },
    push(prev) {
      v1.fn.histPush(prev);
      histPush(h, prev);
    },
    reset() {
      v1.fn.histReset();
      timerDue = null;
      h = resetHistory(snap());
    },
    touch() {
      v1.fn.histTouch();
      timerDue = v1.now() + 500;
    },
    async advance(ms) {
      await v1.advance(ms);
      if (timerDue !== null && v1.now() >= timerDue) {
        timerDue = null;
        commit(h, snap());
      }
    },
    forget() {
      v1.set('histSnap', null);
      h.snap = null;
    },
    setHistory(undo, redo, snapText) {
      v1.set('undoStack', [...undo]);
      v1.set('redoStack', [...redo]);
      v1.set('histSnap', snapText);
      h.undo = [...undo];
      h.redo = [...redo];
      h.snap = snapText;
    },
    undo: (during) => step('undo', during),
    redo: (during) => step('redo', during),
    check,
  };
  check('start');
  return rig;
}

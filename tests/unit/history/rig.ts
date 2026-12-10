// The rig: a history and the board it belongs to, driven the way
// features/history drives the pure cores (modules.md section 3.5):
//   histReset                 -> resetHistory(snapState(state))
//   histPush(prev)            -> histPush(h, prev)
//   histCheckpoint, histRemote-> commit(h, snapState(state))
//   undo / redo               -> commit, then undoStep / redoStep, then what
//                                features/history does around histApply:
//                                  keep = h.redo; ...apply...; h.redo = keep;
//                                  state = clean(JSON.parse(applied)), rendered;
//                                  h.snap = snapState(state)  (recomputed)
// `state` stands in for v1's `state`; `render()` for what syncAll does to it
// (renderLinks fills missing link sides, renderFrames rewrites frame boxes
// from the cards, which have no size here). The 500 ms checkpoint timer runs
// on a clock of its own that only `advance` moves.
//
// `check()` records the three history values, the timer and the snapshot text
// of the board. A rig made with `compact` records them as ids of the texts
// seen so far, and only what changed since the previous check, so a long
// sequence stays readable and small.
import { createHash } from 'node:crypto';
import { clean } from '../../../src/schema/clean';
import { frameRect } from '../../../src/geometry/frames';
import { ensureSides } from '../../../src/geometry/links';
import type { Board, Rect } from '../../../src/schema/types';
import type { Snapshotter } from '../shared/snapshot';
import type { PlainBoard } from './helpers';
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
  /** snapState() just before the call: what the checkpoint at the start of undo/redo saw. */
  before: string;
  /** The history's snapshot after the call: snapState() taken after the applied board was rendered. */
  after: string;
};

export type Rig = {
  /** The history, kept as features/history keeps it. Replaced by reset(). */
  readonly h: HistoryState;
  /** Gives the rig a new board (cleaned, as the app holds it) and records nothing: an edit before its checkpoint. */
  edit(board: PlainBoard): void;
  /** Gives the rig any value as `state`, as it is. */
  editRaw(board: unknown): void;
  /** The current board as plain data. */
  plain(): PlainBoard;
  /** snapState of the current board. */
  snap(): string;
  /** What syncAll does to the board: link sides and frame boxes get filled in. */
  render(): void;
  checkpoint(): void;
  remote(): void;
  push(prev: string): void;
  reset(): void;
  /** histTouch: arms the 500 ms checkpoint timer. */
  touch(): void;
  /** Whether the checkpoint timer is armed. */
  timerPending(): boolean;
  /** Moves the clock; a checkpoint timer that falls due runs the checkpoint. */
  advance(ms: number): void;
  /** Forgets the last checkpoint (histSnap = null), as before the first board opens. */
  forget(): void;
  /** Writes the three history values (copies of the arrays). */
  setHistory(undo: readonly string[], redo: readonly string[], snap: string | null): void;
  /** undo(); `during` runs where histApply runs (between the stack move and the snap recompute). */
  undo(during?: () => void): Applied;
  redo(during?: () => void): Applied;
  /** Records the state of the history (see the header). */
  check(label?: string): void;
};

/** A board as the app renders it, without a DOM: cards measure 0 by 0. */
function renderBoard(board: Board): void {
  const byId = (id: string): Board['cards'][number] | undefined =>
    board.cards.find((c) => c.id === id);
  // v1's rectOf reads the card element; there is no layout, so it is 0 by 0.
  const rectOf = (id: string): Rect => {
    const c = byId(id) as Board['cards'][number];
    return { x: c.x, y: c.y, w: 0, h: 0 };
  };
  board.links.forEach((l) => ensureSides(l, rectOf));
  board.frames.forEach((fr) =>
    Object.assign(
      fr,
      frameRect(fr, rectOf, (id) => !!byId(id)),
    ),
  );
}

/** A snapshot or history text as the snapshot file writes it: a saved board as the JSON it is, anything else quoted. */
function plainText(t: string | null): string {
  if (t === null) return 'null';
  if (t.startsWith('{')) {
    try {
      // Only text that JSON.stringify would write again can stand for itself.
      if (JSON.stringify(JSON.parse(t)) === t) return t;
    } catch {
      /* not JSON: quoted below */
    }
  }
  return JSON.stringify(t);
}

/** What a full check writes: every value, one text per line. */
function fullEntry(h: HistoryState, timer: boolean, current: string): string {
  const list = (name: string, items: readonly string[]): string =>
    items.length
      ? `${name} (${items.length}):\n${items.map((t) => `  ${plainText(t)}`).join('\n')}`
      : `${name}: []`;
  return [
    list('undo', h.undo),
    list('redo', h.redo),
    `snap: ${plainText(h.snap)}`,
    `timer: ${timer}`,
    `board: ${current === h.snap ? '=snap' : plainText(current)}`,
  ].join('\n');
}

/** A list of ids, with each run of three or more consecutive numbers written `from..to`. */
function ids(items: readonly string[]): string {
  const out: string[] = [];
  for (let i = 0; i < items.length;) {
    const first = items[i] as string;
    let j = i;
    if (/^\d+$/.test(first)) {
      while (j + 1 < items.length && items[j + 1] === String(Number(items[j]) + 1)) j++;
    }
    if (j - i >= 2) out.push(`${first}..${items[j]}`);
    else for (let k = i; k <= j; k++) out.push(items[k] as string);
    i = j + 1;
  }
  return `[${out.join(', ')}]`;
}

/**
 * What a compact check writes: texts of 40 characters or more are numbered in
 * order of first appearance (the first entry that has one lists it as
 * `+ n = digest`, the digest being the start of its SHA-1, so two different
 * texts never share a number), shorter ones are written as they are, and only
 * what changed since the previous check is written.
 */
class Pool {
  private readonly ids = new Map<string, number>();
  private last: Record<string, string> = {};
  entry(h: HistoryState, timer: boolean, current: string): string {
    const fresh: string[] = [];
    const id = (t: string | null): string => {
      if (t === null || t.length < 40) return plainText(t);
      let n = this.ids.get(t);
      if (n === undefined) {
        n = this.ids.size + 1;
        this.ids.set(t, n);
        fresh.push(`+ ${n} = ${createHash('sha1').update(t).digest('hex').slice(0, 10)}`);
      }
      return String(n);
    };
    const full: Record<string, string> = {
      undo: ids(h.undo.map(id)),
      redo: ids(h.redo.map(id)),
      snap: id(h.snap),
      timer: String(timer),
      board: id(current),
    };
    const lines = [...fresh];
    for (const k of Object.keys(full)) {
      if (full[k] !== this.last[k]) lines.push(`${k}: ${full[k]}`);
    }
    this.last = full;
    return lines.length ? lines.join('\n') : 'same';
  }
}

/** Starts a rig on `board` with an empty history. */
export function startRig(
  snap: Snapshotter,
  board: PlainBoard,
  options: { compact?: boolean } = {},
): Rig {
  let state: unknown = clean(board);
  let h: HistoryState = resetHistory(snapState(state));
  // The time the checkpoint timer is due at (null: no timer). histRemote leaves it armed.
  let timerDue: number | null = null;
  let now = 0;
  const pool = options.compact ? new Pool() : null;

  const current = (): string => snapState(state);

  function step(kind: 'undo' | 'redo', during?: () => void): Applied {
    const before = current();
    // histCheckpoint, the first thing undo and redo do, clears the timer.
    timerDue = null;
    commit(h, before);
    const returned = kind === 'undo' ? undoStep(h) : redoStep(h);
    if (returned !== null) {
      const keep = h.redo;
      during?.();
      state = clean(JSON.parse(returned));
      renderBoard(state as Board);
      h.redo = keep;
      h.snap = current();
    }
    return { returned, before, after: h.snap as string };
  }

  const rig: Rig = {
    get h() {
      return h;
    },
    edit: (b) => {
      state = clean(b);
    },
    editRaw: (b) => {
      state = b;
    },
    plain: () => JSON.parse(current()) as PlainBoard,
    snap: current,
    render() {
      renderBoard(state as Board);
    },
    checkpoint() {
      timerDue = null;
      commit(h, current());
    },
    remote() {
      commit(h, current());
    },
    push(prev) {
      histPush(h, prev);
    },
    reset() {
      timerDue = null;
      h = resetHistory(current());
    },
    touch() {
      timerDue = now + 500;
    },
    timerPending: () => timerDue !== null,
    advance(ms) {
      now += ms;
      if (timerDue !== null && now >= timerDue) {
        timerDue = null;
        commit(h, current());
      }
    },
    forget() {
      h.snap = null;
    },
    setHistory(undo, redo, snapText) {
      h.undo = [...undo];
      h.redo = [...redo];
      h.snap = snapText;
    },
    undo: (during) => step('undo', during),
    redo: (during) => step('redo', during),
    check(label) {
      const timer = timerDue !== null;
      snap.addJson(pool ? pool.entry(h, timer, current()) : fullEntry(h, timer, current()), label);
    },
  };
  rig.check('start');
  return rig;
}

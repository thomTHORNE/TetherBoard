// Shared fixtures for the change-inbox tests (docs/specs/changes.md). Boards
// come from clean(), so they are canonical, and every run freezes its inputs:
// a module that mutates a board, a meta or a change throws a TypeError.
import { applyChange, parseChange } from '../../../src/changes/changes';
import type { ChangeError } from '../../../src/changes/changes';
import { bodyOf } from '../../../src/schema/body';
import { clean } from '../../../src/schema/clean';
import type { Board, BoardMeta, Card, Frame, Lane, Link } from '../../../src/schema/types';
import { deepFreeze } from '../shared/common';

export const AT = '2026-12-11T17:40:00Z';
export const META: BoardMeta = { name: 'Plan', createdAt: 1700000000000 };

export type Raw = Record<string, unknown>;
export type Outcome = ReturnType<typeof applyChange>;
export type Ok = Extract<Outcome, { ok: true }>;

const RAW: Raw = {
  seq: 3,
  cards: [
    { id: 'c1', x: 10, y: 20, title: 'One', desc: 'alpha beta', done: false, tags: [], num: 1 },
    {
      id: 'c2',
      x: 300,
      y: 20,
      title: 'Two',
      desc: '',
      done: false,
      tags: [
        { id: 't-goal', prop: 'type', label: 'Goal', color: '#387dc9' },
        { id: 't-bug', prop: 'custom', label: 'bug', color: '#cf5148' },
      ],
      num: 2,
    },
    { id: 'c3', x: 600, y: 20, title: 'Three', desc: '', done: true, tags: [], num: 3 },
  ],
  frames: [{ id: 'f1', title: 'Frame', x: 0, y: 0, w: 320, h: 180, cards: ['c1'] }],
  links: [{ id: 'l1', a: 'c1', b: 'c2', dir: 'forward' }],
};

/** A fresh canonical board: three cards, one frame holding c1, one link c1 to c2, no lanes. */
export function board(extra: Raw = {}): Board {
  return clean({ ...RAW, ...extra });
}

/** The base board plus two top lanes (L1 at 100, L2 at 300) and a sub-lane S1 of L1. */
export function laneBoard(laneDir: 'across' | 'down' = 'across'): Board {
  return board({
    laneDir,
    lanes: [
      { id: 'L1', title: 'Now', at: 100 },
      { id: 'L2', title: 'Next', at: 300 },
      { id: 'S1', title: 'Sub', at: 50, parent: 'L1', side: 1 },
    ],
  });
}

export function cardOf(b: Board, id: string): Card {
  const c = b.cards.find((x) => x.id === id);
  if (!c) throw new Error(`no card ${id}`);
  return c;
}
export function frameOf(b: Board, id: string): Frame {
  const f = b.frames.find((x) => x.id === id);
  if (!f) throw new Error(`no frame ${id}`);
  return f;
}
export function linkOf(b: Board, id: string): Link {
  const l = b.links.find((x) => x.id === id);
  if (!l) throw new Error(`no link ${id}`);
  return l;
}
export function laneOf(b: Board, id: string): Lane {
  const l = (b.lanes ?? []).find((x) => x.id === id);
  if (!l) throw new Error(`no lane ${id}`);
  return l;
}

/** parseChange, then applyChange; a parse error comes back in the same shape. All inputs frozen. */
export function run(b: Board, ops: readonly unknown[], meta: BoardMeta = META): Outcome {
  const parsed = parseChange('c1', deepFreeze({ v: 1, at: AT, ops: [...ops] }));
  if (!parsed.ok) return parsed;
  return applyChange(deepFreeze(b), deepFreeze(meta), deepFreeze(parsed.change));
}

/** The accepted outcome; throws with the reason when the change was rejected. */
export function ok(b: Board, ops: readonly unknown[], meta: BoardMeta = META): Ok {
  const r = run(b, ops, meta);
  if (!r.ok) throw new Error(`rejected: ${JSON.stringify(r.error)}`);
  return r;
}

/** The rejection; throws when the change was accepted. */
export function bad(b: Board, ops: readonly unknown[], meta: BoardMeta = META): ChangeError {
  const r = run(b, ops, meta);
  if (r.ok) throw new Error('expected a rejection');
  return r.error;
}

/** Size of the saved body in UTF-8 bytes, as the 200,000-byte rule counts it. */
export function bodyBytes(b: Board, meta: BoardMeta = META): number {
  return new TextEncoder().encode(bodyOf(meta.name, meta.createdAt, b)).length;
}

/**
 * A cleaned copy of `b` with `patch` merged into one item of one of its lists,
 * for differences no op can make. A key set to undefined is left out by clean().
 */
export function patched(
  b: Board,
  list: 'cards' | 'links' | 'frames' | 'lanes',
  id: string,
  patch: Raw,
): Board {
  const items: readonly { id: string }[] = b[list] ?? [];
  if (!items.some((x) => x.id === id)) throw new Error(`no ${list} ${id}`);
  return clean({ ...b, [list]: items.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
}

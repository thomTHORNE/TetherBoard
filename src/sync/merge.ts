// Three-way merge of whole board bodies (docs/specs/merge.md section 1). Pure:
// no DOM, no state, inputs are never mutated.
import type { BoardDoc } from '../schema/types';
import { keepMarks } from './contributed';

export type Prefer = 'local' | 'remote';

type Obj = { [key: string]: unknown };
type List = Obj[];

// Deep equality that ignores key order; a missing key reads as undefined.
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Obj,
    y = b as Obj;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => same(x[k], y[k]));
}

// The side that changed a value wins; if both did, the preferred one.
function pick(b: unknown, l: unknown, r: unknown, p: Prefer): unknown {
  return same(l, b) ? r : same(r, b) ? l : same(l, r) || p === 'local' ? l : r;
}

// The preferred side's elements first, then the other side's own.
const ordered = <T>(l: T[], r: T[], p: Prefer): T[] => [
  ...new Set(p === 'local' ? [...l, ...r] : [...r, ...l]),
];

// Frame membership: an id stays if both sides have it or it is new on one side.
function setMerge(b: string[], l: string[], r: string[], p: Prefer): string[] {
  return ordered(l, r, p).filter((id) => (l.includes(id) && r.includes(id)) || !b.includes(id));
}

const listOf = (v: unknown): List => (Array.isArray(v) ? (v as List) : []);

// Key by key. A frame's `cards` is a set; a card's `tags`, `marks` and `comments` are keyed lists.
function mergeObj(b: Obj | undefined, l: Obj, r: Obj, p: Prefer): Obj {
  const out: Obj = {};
  for (const k of new Set([...Object.keys(l), ...Object.keys(r), ...Object.keys(b ?? {})])) {
    const bv = b?.[k];
    const v =
      k === 'cards'
        ? setMerge((bv as string[]) ?? [], (l[k] ?? []) as string[], (r[k] ?? []) as string[], p)
        : (k === 'tags' || k === 'marks' || k === 'comments') && (bv ?? l[k] ?? r[k]) !== undefined
          ? keyed(listOf(bv), listOf(l[k]), listOf(r[k]), p)
          : pick(bv, l[k], r[k], p);
    if (v !== undefined) out[k] = v;
  }
  settleComments(out, l, r);
  return out;
}

// Comments from both sides read in the order they were written (the sort is
// stable, so the preferred side's come first on a tie). Resolved holds only if a
// side that resolved had seen them all: a comment it didn't know of reopens.
function settleComments(out: Obj, l: Obj, r: Obj): void {
  const all = listOf(out.comments).sort((a, b) => (a.at as number) - (b.at as number));
  if (all.length) out.comments = all;
  else delete out.comments;
  const sawAll = (side: Obj): boolean => {
    const ids = new Set(listOf(side.comments).map((c) => c.id));
    return side.commentsResolved === true && all.every((c) => ids.has(c.id));
  };
  if (!all.length || !(sawAll(l) || sawAll(r))) delete out.commentsResolved;
}

function keyed(b: List, l: List, r: List, p: Prefer): List {
  const at = (xs: List, id: unknown): Obj | undefined => xs.find((e) => e.id === id);
  const out: List = [];
  for (const id of ordered(
    l.map((e) => e.id),
    r.map((e) => e.id),
    p,
  )) {
    const [B, L, R] = [at(b, id), at(l, id), at(r, id)];
    if (L && R) out.push(mergeObj(B, L, R, p));
    else if (!B) out.push((L ?? R) as Obj);
    // Deleted on one side: gone unless the other side changed it and is the preferred one.
    else if (!same(L ?? R, B) && (p === 'local' ? L : R)) out.push((L ?? R) as Obj);
  }
  return out;
}

/** Three-way merge of whole board bodies `{ name, createdAt, ...clean() }`. Inputs are not mutated. */
export function mergeBoards(
  base: BoardDoc | null,
  local: BoardDoc,
  remote: BoardDoc,
  prefer: Prefer,
): BoardDoc {
  const [b, l, r] = [base as Obj | null, local as unknown as Obj, remote as unknown as Obj];
  const list = (k: string): List => keyed(listOf(b?.[k]), listOf(l[k]), listOf(r[k]), prefer);
  const baseIds = new Set(listOf(b?.cards).map((c) => c.id));
  const localIds = new Set(listOf(l.cards).map((c) => c.id));
  const remoteCards = listOf(r.cards);
  const cards = list('cards').map((c) => {
    // A number another viewer already saved stays with its card; this tab's new card is numbered again by clean().
    if (
      baseIds.has(c.id) ||
      !localIds.has(c.id) ||
      !remoteCards.some((x) => x.id !== c.id && x.num === c.num)
    )
      return c;
    const copy = { ...c };
    delete copy.num;
    return copy;
  });
  const res: Obj = {
    name: pick(b?.name, l.name, r.name, prefer),
    createdAt: pick(b?.createdAt, l.createdAt, r.createdAt, prefer),
    seq: Math.max(Number(l.seq) || 0, Number(r.seq) || 0),
    cards: keepMarks(cards, [...listOf(l.cards), ...remoteCards]),
    links: list('links'),
    frames: list('frames'),
    lanes: list('lanes'),
  };
  const dir = pick(b?.laneDir, l.laneDir, r.laneDir, prefer);
  if (dir !== undefined) res.laneDir = dir;
  // One value, like the name; written only when locked.
  if (pick(b?.lock === true, l.lock === true, r.lock === true, prefer)) res.lock = true;
  return res as unknown as BoardDoc;
}

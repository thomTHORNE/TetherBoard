// clean(): turns any stored, imported or remote body into a valid board.
// Rules and output key order: docs/archive/v1-map.md §6.1.
//
// A literal translation of v1. Throughout, `+(v as number)` is v1's unary
// plus; the cast only satisfies the checker. Unary plus maps '' to 0, '3' to 3,
// true to 1 and throws a TypeError on a BigInt or Symbol, where Number() would
// not throw on a BigInt. Fields are read in v1's order, so when two fields
// would throw, the same one throws first.
import { COMMENT_MAX, IMG_MAX_W, MAX_W, MIN_W, PALETTE, SIDES } from './constants';
import { typeOf } from './tags';
import type { Board, Card, Comment, Fields, Frame, Lane, LinkDir, Link, Pin, Side } from './types';

type WithId = Fields & { readonly id: string };

/** A card before the numbering pass: `num` may be missing or deleted, and where its key lands is behaviour. */
type DraftCard = Omit<Card, 'num'> & { num?: number };

const LINK_DIRS: readonly LinkDir[] = ['forward', 'both', 'none'];

// v1 tests plain truthiness before it reads a field (`v && v.k`). Reading a
// field of a truthy primitive is legal and gives undefined, so this narrows
// to a view, not to an object.
const isTruthy = (v: unknown): v is Fields => !!v;
// v1: `v && typeof v.id === 'string'`; functions with a string id pass too.
const hasId = (v: unknown): v is WithId => isTruthy(v) && typeof v.id === 'string';
const isDir = (v: unknown): v is LinkDir => (LINK_DIRS as readonly unknown[]).includes(v);
const isSide = (v: unknown): v is Side => (SIDES as readonly unknown[]).includes(v);

/** A new, valid board built from `src`. Never mutates `src` (db bodies are frozen). */
export function clean(src: unknown): Board {
  const srcCards: readonly unknown[] =
    isTruthy(src) && Array.isArray(src.cards) ? (src.cards as readonly unknown[]) : [];
  const srcLinks: readonly unknown[] =
    isTruthy(src) && Array.isArray(src.links) ? (src.links as readonly unknown[]) : [];
  // v1-quirk: duplicate card ids are kept, not removed.
  const cards: DraftCard[] = srcCards.filter(hasId).map((c) => {
    const card: DraftCard = {
      id: c.id,
      x: Math.round(+(c.x as number) || 0),
      y: Math.round(+(c.y as number) || 0),
      title: String(c.title || ''),
      desc: String(c.desc || ''),
      done: !!c.done,
      // Right after done, so the saved text keeps it next to done.
      ...(c.status === 'focus' || c.status === 'dropped' ? { status: c.status } : {}),
      ...(c.contributed === true ? { contributed: true } : {}),
      tags: [],
    };
    let typed = false;
    (Array.isArray(c.tags) ? (c.tags as readonly unknown[]) : []).filter(hasId).forEach((t) => {
      const label = String(t.label || ''),
        known = typeOf(label);
      // v1-quirk: RegExp.test() converts its argument to text, so a non-string
      // whose text is a colour (['#aabbcc'], an object with toString) passes and
      // is stored as it is, not as text. A Symbol throws a TypeError.
      const color = /^#[0-9a-f]{6}$/i.test(t.color as string) ? (t.color as string) : PALETTE[0];
      const wantsType = t.prop === 'type' || (t.prop !== 'custom' && !!known);
      if (wantsType && known && !typed) {
        typed = true;
        card.tags.push({ id: t.id, prop: 'type', label: known.name, color: known.color });
      }
      // v1-quirk: a second known type tag matches neither branch and is dropped,
      // not kept as a custom tag.
      else if (!(wantsType && known)) card.tags.push({ id: t.id, prop: 'custom', label, color });
    });
    // Here so the keys sit right after tags; left out when empty, so a card without them cleans as before.
    const comments = cleanComments(c.comments);
    if (comments.length) {
      card.comments = comments;
      if (c.commentsResolved === true) card.commentsResolved = true;
    }
    // v1-quirk: the cap tests the raw c.image, even if the image is dropped below.
    if (+(c.w as number) > 0)
      card.w = Math.round(Math.min(c.image ? IMG_MAX_W : MAX_W, Math.max(MIN_W, +(c.w as number))));
    // v1-quirk: an h in (0, 0.5) rounds to 0 and is kept as 0; the next pass
    // drops it, so the saved text changes shape on the second save (bugs.md bug 27).
    if (+(c.h as number) > 0) card.h = Math.round(+(c.h as number));
    if (+(c.num as number) > 0) card.num = Math.floor(+(c.num as number));
    if (isTruthy(c.image) && typeof c.image.asset === 'string' && c.image.asset) {
      card.image = {
        asset: c.image.asset.slice(0, 200),
        w: Math.max(0, Math.round(+(c.image.w as number) || 0)),
        h: Math.max(0, Math.round(+(c.image.h as number) || 0)),
      };
      const cl = (v: unknown): number => Math.min(1, Math.max(0, +(v as number) || 0));
      const seen = new Set<number>();
      let ms = Math.max(0, Math.floor(+(c.mseq as number) || 0));
      card.marks = (Array.isArray(c.marks) ? (c.marks as readonly unknown[]) : [])
        .filter(hasId)
        .map((m) => {
          const o: Pin = {
            id: m.id,
            n: Math.floor(+(m.n as number) || 0),
            x: cl(m.x),
            y: cl(m.y),
            note: String(m.note || '').slice(0, 500),
          };
          // v1-quirk: the 0.01 minimum wins over 1 - x, so x + w can exceed 1 when x > 0.99.
          if (+(m.w as number) > 0 && +(m.h as number) > 0) {
            o.w = Math.max(0.01, Math.min(cl(m.w), 1 - o.x));
            o.h = Math.max(0.01, Math.min(cl(m.h), 1 - o.y));
          }
          return o;
        });
      card.marks.forEach((m) => {
        if (m.n > 0 && !seen.has(m.n)) {
          seen.add(m.n);
          ms = Math.max(ms, m.n);
        } else m.n = 0;
      });
      card.marks.forEach((m) => {
        if (!m.n) m.n = ++ms;
      });
      card.mseq = ms;
    }
    return card;
  });
  const ids = new Set<unknown>(cards.map((c) => c.id));
  const cardMap = new Map<string, DraftCard>(cards.map((c) => [c.id, c]));
  const hasPin = (cid: string, pid: unknown): pid is string => {
    const c = cardMap.get(cid);
    return typeof pid === 'string' && !!c && !!c.marks && c.marks.some((m) => m.id === pid);
  };
  const seenNums = new Set<number>();
  // v1-quirk: `src && src.seq` keeps a falsy src itself, so clean(0n) throws a TypeError.
  let seq = Math.max(0, Math.floor(+((src && (src as Fields).seq) as number) || 0));
  // v1-quirk: a card whose number was missing, zero or taken loses `num` here
  // and gets it back below as its last key (after mseq on an image card); a
  // second clean() keeps it in place, so clean() is not idempotent as text.
  cards.forEach((c) => {
    if (c.num && !seenNums.has(c.num)) {
      seenNums.add(c.num);
      seq = Math.max(seq, c.num);
    } else delete c.num;
  });
  cards.forEach((c) => {
    if (!c.num) c.num = ++seq;
  });
  const used = new Set<unknown>();
  const frames: Frame[] = (
    isTruthy(src) && Array.isArray(src.frames) ? (src.frames as readonly unknown[]) : []
  )
    .filter(hasId)
    .map((fr) => ({
      id: fr.id,
      title: String(fr.title || '').slice(0, 80),
      x: Math.round(+(fr.x as number) || 0),
      y: Math.round(+(fr.y as number) || 0),
      w: Math.max(160, Math.round(+(fr.w as number) || 320)),
      h: Math.max(100, Math.round(+(fr.h as number) || 180)),
      // The first frame that lists a card keeps it.
      cards: (Array.isArray(fr.cards) ? (fr.cards as readonly unknown[]) : []).filter(
        (id): id is string => ids.has(id) && !used.has(id) && !!used.add(id),
      ),
      // Last key, so frames without a status clean exactly as before.
      ...(fr.status === 'focus' || fr.status === 'done' || fr.status === 'dropped'
        ? { status: fr.status }
        : {}),
    }));
  // v1-quirk: duplicate links (by id or by ends) are kept.
  const links: Link[] = srcLinks
    .filter(
      (l): l is WithId & { readonly a: string; readonly b: string } =>
        hasId(l) && ids.has(l.a) && ids.has(l.b) && l.a !== l.b,
    )
    .map((l) => {
      const o: Link = { id: l.id, a: l.a, b: l.b, dir: isDir(l.dir) ? l.dir : 'none' };
      if (isSide(l.as)) o.as = l.as;
      if (isSide(l.bs)) o.bs = l.bs;
      if (typeof l.label === 'string' && l.label.trim()) o.label = l.label.trim().slice(0, 60);
      if (hasPin(l.a, l.am)) o.am = l.am;
      if (hasPin(l.b, l.bm)) o.bm = l.bm;
      return o;
    });
  const lanes = cleanLanes(isTruthy(src) ? src.lanes : undefined);
  // Every card has a num after the second pass above.
  const board: Board = { cards: cards as Card[], seq, frames, links };
  // Last and only with lanes, so a board without lanes cleans exactly as before.
  if (lanes.length) {
    board.laneDir = isTruthy(src) && src.laneDir === 'down' ? 'down' : 'across';
    board.lanes = lanes;
  }
  return board;
}

/** Valid comments in their order: rules in docs/specs/comments.md section 1. */
function cleanComments(src: unknown): Comment[] {
  if (!Array.isArray(src)) return [];
  const seen = new Set<string>();
  const kept: Comment[] = [];
  (src as readonly unknown[]).forEach((c) => {
    if (!hasId(c) || typeof c.text !== 'string') return;
    // Cut before the blank test, or a second clean() would drop what the first kept.
    const text = c.text.slice(0, COMMENT_MAX);
    if (!text.trim() || seen.has(c.id)) return;
    seen.add(c.id);
    const at = typeof c.at === 'number' && Number.isFinite(c.at) && c.at > 0 ? Math.round(c.at) : 0;
    kept.push({ id: c.id, by: c.by === 'author' ? 'author' : 'contributor', at, text });
  });
  return kept;
}

/** Valid lanes in their order: rules in docs/specs/lanes.md section 2. */
function cleanLanes(src: unknown): Lane[] {
  if (!Array.isArray(src)) return [];
  const seen = new Set<string>();
  const kept: Lane[] = [];
  (src as readonly unknown[]).forEach((l) => {
    if (!hasId(l) || seen.has(l.id) || typeof l.title !== 'string') return;
    const title = l.title.trim().slice(0, 80);
    if (!title || typeof l.at !== 'number' || !Number.isFinite(l.at)) return;
    seen.add(l.id);
    const lane: Lane = { id: l.id, title, at: Math.round(l.at) };
    if (l.parent !== undefined) {
      // A broken sub-lane is dropped below, with its own sub-lanes.
      lane.parent = typeof l.parent === 'string' ? l.parent : '';
      if (l.side === 1 || l.side === -1) lane.side = l.side;
    }
    kept.push(lane);
  });
  const byId = new Map(kept.map((l) => [l.id, l]));
  const ok = new Map<string, boolean>();
  // Reaches a top lane through valid sub-lanes, without a loop.
  const rooted = (l: Lane, path: Set<string>): boolean => {
    const known = ok.get(l.id);
    if (known !== undefined) return known;
    let r: boolean;
    if (l.parent === undefined) r = true;
    else if (!l.side || path.has(l.id)) r = false;
    else {
      const p = byId.get(l.parent);
      r = !!p && rooted(p, path.add(l.id));
    }
    ok.set(l.id, r);
    return r;
  };
  return kept.filter((l) => rooted(l, new Set()));
}

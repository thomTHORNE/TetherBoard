// What a change file would do to a board, as the rows of its preview
// (docs/specs/change-files.md section 2). No DOM, no state.
import type { Board, Card, Frame, Lane, Link } from '../schema/types';
import { cardStatus, frameStatus, statusLabel } from '../status/status';
import { canon } from '../util/canon';

export type DiffLine = { text: string } | { label: string; old: string; new: string };

export interface DiffRow {
  num?: number;
  title: string;
  lines: DiffLine[];
}

export interface BoardDiff {
  added: DiffRow[];
  changed: DiffRow[];
  removed: DiffRow[];
  /** What undo does not take back. */
  kept: { comments: number; name: boolean };
  /** Undo takes back at least one thing. */
  undoable: boolean;
}

export function diffCount(d: BoardDiff): number {
  return d.added.length + d.changed.length + d.removed.length;
}

/**
 * A list by id, in its order. clean() keeps duplicate ids, so the second of an
 * id is keyed apart from the first and compared with the second.
 */
function keyed<T extends { id: string }>(list: readonly T[]): Map<string, T> {
  const seen = new Map<string, number>();
  return new Map(
    list.map((item) => {
      const n = seen.get(item.id) ?? 0;
      seen.set(item.id, n + 1);
      return [JSON.stringify([item.id, n]), item];
    }),
  );
}

const byId = <T extends { id: string }>(list: readonly T[]): T[] =>
  [...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/** A card as compared: the order of its lists is no difference. */
const cardText = (c: Card): string =>
  canon({
    ...c,
    tags: byId(c.tags),
    comments: c.comments && byId(c.comments),
    marks: c.marks && byId(c.marks),
  });

const cardTitle = (c: Card | undefined): string => c?.title.trim() || 'Untitled card';
const frameName = (f: Frame): string => f.title.trim() || 'Untitled frame';
const text = (t: string): DiffLine => ({ text: t });

/** A `{label, old, new}` line without the lines of text both sides start and end with. */
function textLine(label: string, before: string, after: string): DiffLine {
  const a = before.split('\n');
  const b = after.split('\n');
  const max = Math.min(a.length, b.length);
  let head = 0;
  while (head < max && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < max - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return {
    label,
    old: a.slice(head, a.length - tail).join('\n'),
    new: b.slice(head, b.length - tail).join('\n'),
  };
}

/** Card id to its frame: the first that lists it. */
function framesOf(board: Board): Map<string, Frame> {
  const out = new Map<string, Frame>();
  board.frames.forEach((f) => f.cards.forEach((id) => out.has(id) || out.set(id, f)));
  return out;
}

/** The lines of a card that is on both boards. */
function cardLines(
  a: Card,
  b: Card,
  frame: { before: Frame | undefined; after: Frame | undefined; gone: boolean },
): { lines: DiffLine[]; said: number; kept: number } {
  const lines: DiffLine[] = [];
  if (a.title !== b.title) lines.push(textLine('Title', a.title, b.title));
  if (a.desc !== b.desc) lines.push(textLine('Description', a.desc, b.desc));
  if (cardStatus(a) !== cardStatus(b))
    lines.push(text(`Status: ${statusLabel(cardStatus(a))} → ${statusLabel(cardStatus(b))}`));
  const tagKey = (t: Card['tags'][number]): string => JSON.stringify([t.id, t.label]);
  const had = new Set(a.tags.map(tagKey));
  const has = new Set(b.tags.map(tagKey));
  b.tags.forEach((t) => had.has(tagKey(t)) || lines.push(text(`Tag added: ${t.label}`)));
  a.tags.forEach((t) => has.has(tagKey(t)) || lines.push(text(`Tag removed: ${t.label}`)));
  // A card left in no frame because its frame was removed is said by the frame's row.
  if (frame.before?.id !== frame.after?.id && (frame.after || !frame.gone))
    lines.push(
      text(
        `Frame: ${frame.before ? frameName(frame.before) : 'none'} → ${frame.after ? frameName(frame.after) : 'none'}`,
      ),
    );
  if (a.x !== b.x || a.y !== b.y) lines.push(text('Moved'));
  if (a.w !== b.w || a.h !== b.h) lines.push(text('Resized'));
  // A card removed and added again under its id: what it lost must show.
  if (canon(a.image) !== canon(b.image))
    lines.push(text(!b.image ? 'Picture removed' : a.image ? 'Picture changed' : 'Picture added'));
  if (canon(a.marks) !== canon(b.marks))
    lines.push(text(b.marks?.length ? 'Image notes changed' : 'Image notes removed'));
  if (a.num !== b.num) lines.push(text(`Number: #${a.num} → #${b.num}`));
  const old = new Map((a.comments ?? []).map((c) => [c.id, c.text]));
  const said = lines.length;
  const added: DiffLine[] = [];
  const edited: DiffLine[] = [];
  (b.comments ?? []).forEach((c) => {
    const was = old.get(c.id);
    if (was === undefined) added.push(text(`New comment: “${c.text}”`));
    else if (was !== c.text) edited.push(textLine('Comment', was, c.text));
  });
  lines.push(...added, ...edited);
  if (a.commentsResolved && !b.commentsResolved) lines.push(text('Conversation reopened'));
  return { lines, said, kept: added.length + edited.length };
}

/** `#1 One → #2 Two · “label”`, with the cards named as on `board`. */
function linkLine(l: Link, board: ReadonlyMap<string, string>): string {
  const arrow = l.dir === 'both' ? '↔' : l.dir === 'none' ? '–' : '→';
  const name = (id: string): string => board.get(id) ?? 'Untitled card';
  return `${name(l.a)} ${arrow} ${name(l.b)}${l.label ? ` · “${l.label}”` : ''}`;
}

export function diffBoards(
  before: Board,
  after: Board,
  names: { before: string; after: string },
): BoardDiff {
  const d: BoardDiff = {
    added: [],
    changed: [],
    removed: [],
    kept: { comments: 0, name: false },
    undoable: false,
  };
  /** A row that undo takes back. */
  const push = (list: DiffRow[], row: DiffRow): void => {
    list.push(row);
    d.undoable = true;
  };

  if (names.before !== names.after) {
    d.changed.push({ title: 'Board name', lines: [text(`${names.before} → ${names.after}`)] });
    d.kept.name = true;
  }

  // Cards
  const oldCards = keyed(before.cards);
  const newCards = keyed(after.cards);
  const oldIds = new Set(before.cards.map((c) => c.id));
  const newIds = new Set(after.cards.map((c) => c.id));
  const oldFrameOf = framesOf(before);
  const newFrameOf = framesOf(after);
  const frameIds = new Set(after.frames.map((f) => f.id));
  newCards.forEach((c, key) => {
    const was = oldCards.get(key);
    if (!was) {
      const frame = newFrameOf.get(c.id);
      push(d.added, {
        title: cardTitle(c),
        lines: [
          text(frame ? `New card in the frame ${frameName(frame)}` : 'New card'),
          ...(c.desc.trim() ? [{ label: 'Description', old: '', new: c.desc }] : []),
          ...(c.comments ?? []).map((k) => text(`Comment: “${k.text}”`)),
        ],
      });
      return;
    }
    const frame = {
      before: oldFrameOf.get(c.id),
      after: newFrameOf.get(c.id),
      gone: !!oldFrameOf.get(c.id) && !frameIds.has((oldFrameOf.get(c.id) as Frame).id),
    };
    const { lines, said, kept } = cardLines(was, c, frame);
    if (!lines.length) {
      if (cardText(was) === cardText(c)) return;
      lines.push(text('Changed'));
    }
    d.kept.comments += kept;
    d.changed.push({ num: c.num, title: cardTitle(c), lines });
    // Undo leaves comments and the resolved mark alone.
    if (said > 0 || lines.some((l) => 'text' in l && l.text === 'Changed')) d.undoable = true;
  });
  const goneLinks = new Set(before.links.map((l) => l.id));
  after.links.forEach((l) => goneLinks.delete(l.id));
  oldCards.forEach((c, key) => {
    if (newCards.has(key)) return;
    const links = before.links.filter(
      (l) => (l.a === c.id || l.b === c.id) && goneLinks.has(l.id),
    ).length;
    const comments = c.comments?.length ?? 0;
    const lines: DiffLine[] = [];
    if (links) lines.push(text(links === 1 ? 'Its link goes too' : `Its ${links} links go too`));
    if (comments)
      lines.push(text(comments === 1 ? 'Its comment goes too' : `Its ${comments} comments go too`));
    push(d.removed, { num: c.num, title: cardTitle(c), lines });
  });

  // Links. A new card has no number the agent or the user has seen.
  const oldNames = new Map(before.cards.map((c) => [c.id, `#${c.num} ${cardTitle(c)}`]));
  const newNames = new Map(
    after.cards.map((c) => [c.id, oldIds.has(c.id) ? `#${c.num} ${cardTitle(c)}` : cardTitle(c)]),
  );
  const oldLinks = keyed(before.links);
  const newLinks = keyed(after.links);
  newLinks.forEach((l, key) => {
    const was = oldLinks.get(key);
    if (!was) return push(d.added, { title: 'Link', lines: [text(linkLine(l, newNames))] });
    if (canon(was) === canon(l)) return;
    const lines = [text(linkLine(l, newNames))];
    const quoted = (s: string | undefined): string => (s ? `“${s}”` : 'none');
    if (was.label !== l.label) lines.push(text(`Label: ${quoted(was.label)} → ${quoted(l.label)}`));
    if (was.dir !== l.dir) lines.push(text('Direction changed'));
    if (was.as !== l.as || was.bs !== l.bs || was.am !== l.am || was.bm !== l.bm)
      lines.push(text('Attachment changed'));
    push(d.changed, { title: 'Link', lines });
  });
  oldLinks.forEach((l, key) => {
    // A link that went with one of its cards is said by the card's row.
    if (newLinks.has(key) || !newIds.has(l.a) || !newIds.has(l.b)) return;
    push(d.removed, { title: 'Link', lines: [text(linkLine(l, oldNames))] });
  });

  // Frames. A difference in their cards alone is said by the cards' rows.
  const frameTitle = (f: Frame): string => `Frame “${frameName(f)}”`;
  const oldFrames = keyed(before.frames);
  const newFrames = keyed(after.frames);
  newFrames.forEach((f, key) => {
    const was = oldFrames.get(key);
    if (!was) return push(d.added, { title: frameTitle(f), lines: [text('New frame')] });
    const lines: DiffLine[] = [];
    if (was.title !== f.title) lines.push(text(`Name: ${frameName(was)} → ${frameName(f)}`));
    const [s, t] = [frameStatus(was), frameStatus(f)];
    if (s !== t) lines.push(text(`Status: ${statusLabel(s)} → ${statusLabel(t)}`));
    if (was.x !== f.x || was.y !== f.y) lines.push(text('Moved'));
    if (was.w !== f.w || was.h !== f.h) lines.push(text('Resized'));
    if (lines.length) push(d.changed, { title: frameTitle(f), lines });
  });
  oldFrames.forEach((f, key) => {
    if (newFrames.has(key)) return;
    const stay = f.cards.some((id) => newIds.has(id));
    push(d.removed, { title: frameTitle(f), lines: stay ? [text('Its cards stay')] : [] });
  });

  // Lanes
  const laneTitle = (l: Lane): string => `Lane “${l.title}”`;
  const oldLanes = keyed(before.lanes ?? []);
  const newLanes = keyed(after.lanes ?? []);
  newLanes.forEach((l, key) => {
    const was = oldLanes.get(key);
    if (!was) return push(d.added, { title: laneTitle(l), lines: [] });
    const lines: DiffLine[] = [];
    if (was.title !== l.title) lines.push(text(`Name: ${was.title} → ${l.title}`));
    // Lanes turned the other way have all moved.
    if (
      was.at !== l.at ||
      was.parent !== l.parent ||
      was.side !== l.side ||
      before.laneDir !== after.laneDir
    )
      lines.push(text('Moved'));
    if (lines.length) push(d.changed, { title: laneTitle(l), lines });
  });
  oldLanes.forEach((l, key) => {
    if (!newLanes.has(key)) push(d.removed, { title: laneTitle(l), lines: [] });
  });

  return d;
}

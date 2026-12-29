// Search over the open board and the board list (docs/proposals/toolbar.md
// section 5): pure, no DOM. The order of the categories never changes, so the
// same text always gives the same list; a category without a match is left out.
import { commentsOption, filterOptions, numQuery, statusOptions } from '../filter/filter';
import type { Board, BoardTag, Card, Comment, Link, Pin } from '../schema/types';
import { cardStatus, statusLabel } from '../status/status';
import { plural } from '../util/text';

/** Rows a category shows before the rest fold into "N more". */
export const MAX_ROWS = 5;

/** A half-open range of a string: where the text matched. */
export type Range = readonly [number, number];

export type HitKind =
  'card' | 'filter' | 'frame' | 'lane' | 'link' | 'note' | 'comment' | 'board' | 'action';

export interface Hit {
  /** Unique in a list, and the same row's id after the board changes. A filter's is its key. */
  id: string;
  kind: HitKind;
  label: string;
  at: Range | null;
  sub: string;
  subAt: Range | null;
  /** The id of the card (a note's or comment's card too), frame, lane, link or board, the filter's key, or the action's name. */
  target: string;
  pinId?: string;
  commentId?: string;
  /** The board a card is on, when that is another sheet. */
  board?: string;
  contributed?: true;
}

export interface Group {
  /** Unique in a list: the label, or `sheet:` and the board's id, as a sheet can have any name. */
  key: string;
  label: string;
  /** Set for the cards of a sheet: the open one's, or another's. */
  sheet?: 'open' | 'other';
  hits: Hit[];
  /** Matches left out of `hits`. */
  more: number;
}

export interface SearchInput {
  board: Board;
  boards: Iterable<{ id: string; name: string }>;
  currentId: string | null;
  /** The filters that are on: not offered again. */
  keys: ReadonlySet<string>;
  text: string;
  /** What can be run now, by name. */
  actions?: readonly { name: string }[];
  /** When the open board has other sheets: its own sheet name, and theirs with their cards, in order. */
  sheets?: {
    open: string;
    others: readonly { id: string; name: string; cards: readonly Card[] }[];
  };
  /** Keys of the categories to list in full. */
  all?: ReadonlySet<string>;
}

/** A category before its rows are folded. */
type Found = Omit<Group, 'more'>;

/** Without case and accents. */
const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Where the folded text `q` is in `s`, as a range of `s` itself (folding can change lengths). */
function rangeOf(s: string, q: string): Range | null {
  if (!q) return null;
  let folded = '';
  const from: number[] = [];
  let i = 0;
  for (const ch of s) {
    const f = fold(ch);
    for (let n = 0; n < f.length; n++) from.push(i);
    folded += f;
    i += ch.length;
  }
  const k = folded.indexOf(q);
  if (k < 0) return null;
  const end = from[k + q.length];
  return [from[k] as number, end ?? s.length];
}

const shift = (r: Range | null, by: number): Range | null => r && [r[0] + by, r[1] + by];

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** A description or a comment around its match, on one line. */
function excerpt(desc: string, q: string): { sub: string; subAt: Range | null } {
  const s = oneLine(desc);
  const r = rangeOf(s, q);
  if (!r) return { sub: s.slice(0, 60), subAt: null };
  // Starts at a word, up to 12 characters before the match.
  const start = r[0] <= 12 ? 0 : s.lastIndexOf(' ', Math.max(r[0] - 6, 0)) + 1;
  const end = Math.min(s.length, Math.max(r[1], start + 60));
  const head = start > 0 ? '… ' : '';
  return {
    sub: head + s.slice(start, end) + (end < s.length ? '…' : ''),
    subAt: shift(r, head.length - start),
  };
}

/** The row for something whose name is `name`, after a `#n ` or `#n.p ` if it has a number. */
function hit(kind: HitKind, target: string, name: string, q: string, num = '', sub = ''): Hit {
  const lead = num && num + ' ';
  return {
    id: kind + ':' + target,
    kind,
    label: lead + name,
    at: shift(rangeOf(name, q), lead.length),
    sub,
    subAt: null,
    target,
  };
}

const cardHit = (c: Card, q: string): Hit => ({
  ...hit(
    'card',
    c.id,
    c.title.trim() || 'Untitled card',
    q,
    '#' + c.num,
    statusLabel(cardStatus(c)),
  ),
  ...(c.contributed ? { contributed: true } : {}),
});

const noteHit = (c: Card, p: Pin, q: string): Hit => ({
  ...hit('note', c.id, p.note.trim() || 'Marker ' + p.n, q, `#${c.num}.${p.n}`),
  id: 'note:' + c.id + '/' + p.id,
  pinId: p.id,
});

function commentHit(card: Card, c: Comment, q: string): Hit {
  const { sub: text, subAt: at } = excerpt(c.text, q);
  const lead = `#${card.num} `;
  const by = c.by === 'author' ? 'Author' : 'Contributor';
  return {
    id: `comment:${card.id}/${c.id}`,
    kind: 'comment',
    label: lead + text,
    at: shift(at, lead.length),
    sub: card.commentsResolved ? by + ' · Resolved' : by,
    subAt: null,
    target: card.id,
    commentId: c.id,
  };
}

const filterHit = (t: { key: string; label: string }, n: number, q: string): Hit => ({
  ...hit('filter', t.key, t.label, q, '', plural(n, 'card', 'cards')),
  id: t.key,
});

function linkEnds(l: Link, cards: ReadonlyMap<string, Card>): string {
  const a = cards.get(l.a),
    b = cards.get(l.b);
  if (!a || !b) return '';
  return `#${a.num} ${l.dir === 'both' ? '↔' : l.dir === 'none' ? '–' : '→'} #${b.num}`;
}

/** The items whose name has `q`, those that start with it first; ties keep their order. */
function named<T>(items: Iterable<T>, name: (t: T) => string, q: string): T[] {
  const starts: T[] = [],
    has: T[] = [];
  for (const t of items) {
    const k = fold(name(t).trim()).indexOf(q);
    if (k >= 0) (k ? has : starts).push(t);
  }
  return [...starts, ...has];
}

function goTo(input: SearchInput): Hit[] {
  const t = numQuery(input.text, input.board.cards);
  if (!t) return [];
  const h = t.pin ? noteHit(t.card, t.pin, '') : cardHit(t.card, '');
  return [{ ...h, id: 'goto:' + t.card.id }];
}

function cardHits(cards: readonly Card[], q: string): Hit[] {
  const inTitle = named(cards, (c) => c.title, q);
  const seen = new Set(inTitle);
  const inDesc = cards.filter((c) => !seen.has(c) && fold(oneLine(c.desc)).includes(q));
  return [
    ...inTitle.map((c) => cardHit(c, q)),
    ...inDesc.map((c) => ({ ...cardHit(c, q), at: null, ...excerpt(c.desc, q) })),
  ];
}

/** A number or `is:` means the open sheet: every sheet numbers its own cards. */
const ON_OPEN_SHEET = /^(#\d|is:)/i;

/** Whether a text is looked for on the other sheets too. */
export const searchesSheets = (text: string): boolean =>
  !!text.trim() && !ON_OPEN_SHEET.test(text.trim());

/** The other sheets' cards, a category for each sheet. */
function sheetGroups({ sheets, text }: SearchInput, q: string): Found[] {
  if (!sheets || !searchesSheets(text)) return [];
  return sheets.others.map((s) => ({
    key: 'sheet:' + s.id,
    label: s.name,
    sheet: 'other',
    hits: cardHits(s.cards, q).map((h) => ({ ...h, id: `sheet:${s.id}/${h.target}`, board: s.id })),
  }));
}

function filterHits(input: SearchInput, q: string): Hit[] {
  const { board, keys, text } = input;
  const count = (key: string): number =>
    board.cards.filter((c) => 'is:' + cardStatus(c) === key).length;
  return [
    ...statusOptions(text, keys).map((o) => filterHit(o, count(o.key), q)),
    ...commentsOption(board.cards, keys, text).map((o) => filterHit(o, o.count, q)),
    ...named(filterOptions(board.cards, keys, ''), (t) => t.label, q).map((t) =>
      filterHit(t, t.count, q),
    ),
  ];
}

function noteHits(cards: readonly Card[], q: string): Hit[] {
  const notes = cards.flatMap((card) => (card.marks || []).map((pin) => ({ card, pin })));
  return named(notes, (n) => n.pin.note, q).map((n) => noteHit(n.card, n.pin, q));
}

/** Latest first, as Open comments lists them; in resolved conversations too, which nothing else lists. */
function commentHits(cards: readonly Card[], q: string): Hit[] {
  return cards
    .flatMap((card) => (card.comments ?? []).map((c) => ({ card, c })))
    .filter(({ c }) => fold(oneLine(c.text)).includes(q))
    .sort((a, b) => b.c.at - a.c.at)
    .map(({ card, c }) => commentHit(card, c, q));
}

/** Rows for things with a plain name: frames, lanes, links and boards. */
function plainHits<T extends { id: string }>(
  kind: HitKind,
  items: Iterable<T>,
  name: (t: T) => string,
  q: string,
  sub?: (t: T) => string,
): Hit[] {
  return named(items, name, q).map((t) => hit(kind, t.id, name(t).trim(), q, '', sub?.(t)));
}

/** Without a text: the board's tags, by kind, as the filter menu always listed them. */
function tagGroups(input: SearchInput): Group[] {
  const tags = filterOptions(input.board.cards, input.keys, '');
  const group = (label: string, of: (t: BoardTag) => boolean): Group => ({
    key: label,
    label,
    hits: tags.filter(of).map((t) => filterHit(t, t.count, '')),
    more: 0,
  });
  return [
    group('Type', (t) => t.prop === 'type'),
    group('Custom', (t) => t.prop !== 'type'),
  ].filter((g) => g.hits.length);
}

/** Everything `input.text` finds, by category. */
export function search(input: SearchInput): Group[] {
  const { board, all } = input;
  const q = fold(input.text.trim());
  if (!q) return tagGroups(input);
  const byId = new Map(board.cards.map((c) => [c.id, c]));
  const others = [...input.boards].filter((b) => b.id !== input.currentId);
  const cards: Found = { key: 'Cards', label: 'Cards', hits: cardHits(board.cards, q) };
  const category = ([label, hits]: [string, Hit[]]): Found => ({ key: label, label, hits });
  const onBoard: [string, Hit[]][] = [
    ['Filter', filterHits(input, q)],
    [
      'Frames',
      plainHits(
        'frame',
        board.frames,
        (f) => f.title,
        q,
        (f) => plural(f.cards.length, 'card', 'cards'),
      ),
    ],
    ['Lanes', plainHits('lane', board.lanes || [], (l) => l.title, q)],
    [
      'Links',
      plainHits(
        'link',
        board.links,
        (l) => l.label || '',
        q,
        (l) => linkEnds(l, byId),
      ),
    ],
    ['Image notes', noteHits(board.cards, q)],
    ['Comments', commentHits(board.cards, q)],
  ];
  const elsewhere: [string, Hit[]][] = [
    ['Boards', plainHits('board', others, (b) => b.name, q)],
    // Last, so that Enter on a half-typed word never changes the board while anything else matches.
    [
      'Actions',
      named(input.actions ?? [], (a) => a.name, q).map((a) => hit('action', a.name, a.name, q)),
    ],
  ];
  const found: Found[] = [
    category(['Go to', goTo(input)]),
    input.sheets ? { ...cards, label: input.sheets.open, sheet: 'open' } : cards,
    ...onBoard.map(category),
    ...sheetGroups(input, q),
    ...elsewhere.map(category),
  ];
  return found
    .filter((g) => g.hits.length)
    .map((g) => {
      const shown = all?.has(g.key) ? g.hits : g.hits.slice(0, MAX_ROWS);
      return { ...g, hits: shown, more: g.hits.length - shown.length };
    });
}

/** The cards of these boards that `text` finds, a category for each board; `#12` or `12` also finds that number on each. */
export function searchCards(
  boards: readonly { id: string; label: string; cards: readonly Card[] }[],
  text: string,
  all?: ReadonlySet<string>,
): Group[] {
  const q = fold(text.trim());
  if (!q) return [];
  const num = Number(/^#?(\d+)$/.exec(q)?.[1] ?? NaN);
  return boards.flatMap(({ id, label, cards }) => {
    const numbered = cards.filter((c) => c.num === num);
    const hits = [
      ...numbered.map((c) => cardHit(c, '')),
      ...cardHits(
        cards.filter((c) => !numbered.includes(c)),
        q,
      ),
      // Next to a title goes only where in the description the text is.
    ].map((h) => ({
      ...h,
      id: `${id}/${h.target}`,
      board: id,
      sub: h.at || !h.subAt ? '' : h.sub,
    }));
    if (!hits.length) return [];
    const shown = all?.has(id) ? hits : hits.slice(0, MAX_ROWS);
    return [{ key: id, label, hits: shown, more: hits.length - shown.length }];
  });
}

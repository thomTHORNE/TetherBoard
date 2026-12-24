import { tagKey } from '../schema/tags';
import type { BoardTag, Card, FilterTag, Pin } from '../schema/types';
import { STATUSES, cardStatus, statusLabel } from '../status/status';

/** Colours of the status options and chips (the status looks in app.css use the same hues). */
const STATUS_COLORS: Readonly<Record<string, string>> = {
  focus: '#2783de',
  active: '#a19e99',
  done: '#50946e',
  dropped: '#7d7a75',
};

const COMMENTS_KEY = 'is:comments';

const hasOpenComments = (card: Card): boolean => !!card.comments && !card.commentsResolved;

/** "Open comments", when the typed text starts its name or `is:comments`, it isn't in the filter yet and some card has any. */
export function commentsOption(
  cards: readonly Card[],
  keys: ReadonlySet<string>,
  input: string,
): BoardTag[] {
  const q = input.trim().toLowerCase();
  const count = cards.filter(hasOpenComments).length;
  if (!q || !count || keys.has(COMMENTS_KEY)) return [];
  if (![COMMENTS_KEY, 'comments', 'open comments'].some((s) => s.startsWith(q))) return [];
  return [{ key: COMMENTS_KEY, prop: 'is', label: 'Open comments', color: '#7d7a75', count }];
}

/** Whether the card has a tag in the active filter. False when no filter is set. */
export function matchesFilter(card: Card, keys: ReadonlySet<string>): boolean {
  // v1-quirk: with no keys, `card.tags` is never read, so a card without a
  // tags array is "no match" instead of a TypeError.
  // A blank label is not skipped here (unlike boardTags): its key ('custom:')
  // still matches if it is in the set.
  // A card's own status counts, a frame's does not.
  return (
    keys.size > 0 &&
    (keys.has('is:' + cardStatus(card)) ||
      (keys.has(COMMENTS_KEY) && hasOpenComments(card)) ||
      card.tags.some((t) => keys.has(tagKey(t))))
  );
}

/** Statuses whose `is:<name>` or `<name>` starts with the typed text, not yet in the filter. */
export function statusOptions(input: string, keys: ReadonlySet<string>): FilterTag[] {
  const q = input.trim().toLowerCase();
  if (!q) return [];
  return STATUSES.filter(
    (s) => !keys.has('is:' + s) && (('is:' + s).startsWith(q) || s.startsWith(q)),
  ).map((s) => ({ key: 'is:' + s, prop: 'is', label: statusLabel(s), color: STATUS_COLORS[s] }));
}

/**
 * Every distinct tag on the board, counted: type tags first, then by label.
 * Blank labels are skipped; the first occurrence of a key gives the label
 * (trimmed), prop and colour.
 */
export function boardTags(cards: readonly Card[]): BoardTag[] {
  const m = new Map<string, BoardTag>();
  cards.forEach((c) =>
    c.tags.forEach((t) => {
      if (!t.label.trim()) return;
      const k = tagKey(t);
      let e = m.get(k);
      if (!e)
        m.set(k, (e = { key: k, prop: t.prop, label: t.label.trim(), color: t.color, count: 0 }));
      e.count++;
    }),
  );
  // v1-quirk: the comparator is inconsistent for two different props that are
  // both not 'type' (each sorts after the other), so the order of such tags
  // depends on the engine's sort. Labels compare with the default locale.
  return [...m.values()].sort(
    (a, b) =>
      (a.prop === b.prop ? 0 : a.prop === 'type' ? -1 : 1) || a.label.localeCompare(b.label),
  );
}

/** Board tags not yet in the filter whose label contains the typed text (trimmed, case-insensitive). */
export function filterOptions(
  cards: readonly Card[],
  keys: ReadonlySet<string>,
  input: string,
): BoardTag[] {
  const q = input.trim().toLowerCase();
  return boardTags(cards).filter(
    (t) => !keys.has(t.key) && (!q || t.label.toLowerCase().includes(q)),
  );
}

/**
 * The card (and pin) a `#n` or `#n.p` query names, as the very objects in
 * `cards`; null if the text is no such query or nothing matches.
 */
export function numQuery(
  input: string,
  cards: readonly Card[],
): { card: Card; pin: Pin | null } | null {
  // v1-quirk: `\d+` and `+m[1]` make `#007` card 7; the `#` is optional; `#5.`
  // is no query at all.
  const m = input.trim().match(/^#?(\d+)(?:\.(\d+))?$/);
  if (!m) return null;
  const card = cards.find((c) => c.num === +m[1]);
  if (!card) return null;
  // v1-quirk: the suffix is tested as a string, so `.0` ("0" is truthy) looks
  // for a pin numbered 0 and gives null if there is none, not the card alone.
  if (!m[2]) return { card, pin: null };
  const pin = (card.marks || []).find((p) => p.n === +m[2]);
  return pin ? { card, pin } : null;
}

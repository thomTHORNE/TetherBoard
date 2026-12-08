import { TYPES } from './constants';
import type { Card, Tag, TypeDef } from './types';

/** The card type a label names (case-insensitive, trimmed), as a fresh object; null if none. */
export function typeOf(label: unknown): TypeDef | null {
  // v1-quirk: `label || ''` turns every falsy value (0, NaN, false, null) into '',
  // but a truthy non-string goes through String(), so ['goal'] is Goal.
  const k = String(label || '')
    .trim()
    .toLowerCase();
  const t = TYPES.find(([n]) => n.toLowerCase() === k);
  return t ? { name: t[0], color: t[1] } : null;
}

/** The card's first type tag (the tag object itself), if any. */
export function cardType(card: Pick<Card, 'tags'>): Tag | undefined {
  return card.tags.find((t) => t.prop === 'type');
}

/** Filter key of a tag. Throws a TypeError, like v1, if `label` is not a string. */
export function tagKey(t: Pick<Tag, 'prop' | 'label'>): string {
  return t.prop + ':' + t.label.trim().toLowerCase();
}

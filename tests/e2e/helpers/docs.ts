// Document builders for links, frames and tags, in the exact shape and key
// order v1's clean() produces (v1-map §6.1), so that they are fixed points of
// clean(): a document built from them loads and saves unchanged. Cards and
// boards come from fixtures.ts (`cardDoc`, `boardDoc`). The fixed-point
// property is checked against the v1 oracle in tags.spec.ts.
import type { JsonObject } from '../fixtures';

export type Side = 'top' | 'right' | 'bottom' | 'left';
export type Dir = 'forward' | 'both' | 'none';

/** v1's fixed type tags (TYPES, v1 678): canonical label → colour. */
export const TYPE_COLORS = {
  Goal: '#387dc9',
  Action: '#50946e',
  'Open question': '#cf5148',
  Decision: '#9a6bb4',
  Assumption: '#cb9434',
  Risk: '#d27b2d',
  Context: '#7d7a75',
  Branch: '#c14c8a',
} as const;
export type TypeName = keyof typeof TYPE_COLORS;

/** v1's tag palette (PALETTE, v1 675), in order. */
export const PALETTE = [
  '#7d7a75',
  '#9f765a',
  '#d27b2d',
  '#cb9434',
  '#50946e',
  '#387dc9',
  '#9a6bb4',
  '#c14c8a',
  '#cf5148',
] as const;

/** A link as clean() keeps it: id, a, b, dir, [as], [bs], [label], [am], [bm]. */
export const linkDoc = (
  id: string,
  a: string,
  b: string,
  dir: Dir = 'forward',
  extra: { as?: Side; bs?: Side; label?: string; am?: string; bm?: string } = {},
): JsonObject => {
  const l: JsonObject = { id, a, b, dir };
  if (extra.as !== undefined) l.as = extra.as;
  if (extra.bs !== undefined) l.bs = extra.bs;
  if (extra.label !== undefined) l.label = extra.label;
  if (extra.am !== undefined) l.am = extra.am;
  if (extra.bm !== undefined) l.bm = extra.bm;
  return l;
};

/** A frame as clean() keeps it: id, title, x, y, w, h, cards. */
export const frameDoc = (
  id: string,
  title: string,
  x: number,
  y: number,
  w: number,
  h: number,
  cards: string[] = [],
): JsonObject => ({ id, title, x, y, w, h, cards });

/** A type tag: clean() stores the canonical label and the type's colour. */
export const typeTag = (id: string, name: TypeName): JsonObject => ({
  id,
  prop: 'type',
  label: name,
  color: TYPE_COLORS[name],
});

/** A custom tag: id, prop, label, color. */
export const customTag = (id: string, label: string, color: string = PALETTE[0]): JsonObject => ({
  id,
  prop: 'custom',
  label,
  color,
});

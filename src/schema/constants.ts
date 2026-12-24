import type { Side } from './types';

// Order is behaviour: a new tag's colour is PALETTE[tags.length % 9], and
// PALETTE[0] is the colour clean() gives a tag with an invalid one.
export const PALETTE: readonly string[] = [
  '#7d7a75',
  '#9f765a',
  '#d27b2d',
  '#cb9434',
  '#50946e',
  '#387dc9',
  '#9a6bb4',
  '#c14c8a',
  '#cf5148',
];

/** Sides of a card, in the order nearestSide breaks ties (the earlier side wins). */
export const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];

/** Card types as [name, colour]; order is the order of the type picker. */
export const TYPES: readonly (readonly [name: string, color: string])[] = [
  ['Goal', '#387dc9'],
  ['Action', '#50946e'],
  ['Open question', '#cf5148'],
  ['Decision', '#9a6bb4'],
  ['Assumption', '#cb9434'],
  ['Risk', '#d27b2d'],
  ['Context', '#7d7a75'],
  ['Branch', '#c14c8a'],
];

/** Card widths in world px: default, clean()'s clamp for text cards and for image cards, new image card. */
export const CARD_W = 264;
export const MIN_W = 200;
export const MAX_W = 720;
export const IMG_MAX_W = 1400;
export const IMG_W = 480;

/** Longest comment text, in UTF-16 units. */
export const COMMENT_MAX = 4000;

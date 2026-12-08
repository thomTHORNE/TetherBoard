import type { PinRect, Rect } from '../schema/types';

// Geometry touches no DOM: the canvas measures cards and pins and passes the
// measurement in as these functions.

/** A card's rectangle in world coordinates. v1's rectOf throws a TypeError for an id that is not a card. */
export type RectOf = (cardId: string) => Rect;

/** A pin's rectangle in world coordinates, or null when it can't be measured (no card, element, pin or visible image box). */
export type PinRectOf = (cardId: string, pinId: string) => PinRect | null;

// The cards of a board as stored: what search and links between boards read
// of the boards that aren't open.
import { clean } from '../schema/clean';
import type { Card } from '../schema/types';
import { store } from './store';

// Read once per body: a save or a remote change brings a new one, and every
// key typed in a search reads them all.
const read = new WeakMap<object, readonly Card[]>();

/** The cards of the board's stored body; none if there is no such board. For the open board, edits not saved yet are missing. */
export function storedCards(id: string): readonly Card[] {
  const data = store.boards.get(id)?.data;
  if (typeof data !== 'object' || data === null) return [];
  let cards = read.get(data);
  if (!cards) read.set(data, (cards = clean(data).cards));
  return cards;
}

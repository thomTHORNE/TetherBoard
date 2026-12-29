// Going to the card at the other end of a link, and "Back to" the one it was
// followed from (mockup 35).
import type { CrosslinkEnd } from '../../schema/types';
import { cardById, store } from '../../store/store';
import { storedCards } from '../../store/stored-cards';
import { query } from '../../util/dom';
import { openBoard } from '../boards/boards';
import { goToCard } from '../cards/cards';
import { boardLabel, titleOf } from './view';

type Place = Pick<CrosslinkEnd, 'board' | 'card'>;

// Private feature state: where the last link was followed from, and the board it led to.
let back: (Place & { at: string }) | null = null;

/** Opens the board at the card. */
export async function goToSheet(board: string, cardId: string): Promise<void> {
  await openBoard(board);
  // Saving the board left behind takes a moment: another may have been opened since, or the card deleted.
  const card = store.currentId === board && cardById(cardId);
  if (card) goToCard(card);
}

/** Goes to a link's other end from a card of the open board. */
export async function follow(to: Place, fromCard: string): Promise<void> {
  const board = store.currentId;
  // The way back, by the link itself: nothing to come back to after it.
  const returns = back?.board === to.board && back.card === to.card;
  await goToSheet(to.board, to.card);
  if (store.currentId !== to.board || !board) return;
  back = returns ? null : { board, card: fromCard, at: to.board };
  renderBack();
}

/** Shows the button on the board the link led to; any other board ends it. */
export function renderBack(): void {
  const btn = query('#xlinks-back', HTMLButtonElement);
  if (back && (back.at !== store.currentId || !store.boards.has(back.board))) back = null;
  btn.hidden = !back;
  if (!back) return;
  const from = back;
  const card = storedCards(from.board).find((c) => c.id === from.card);
  query('#xlinks-back b', HTMLElement).textContent = card
    ? `#${card.num} ${titleOf(card.title)}`
    : '';
  query('#xlinks-back small', HTMLElement).textContent = boardLabel(from.board);
}

export function initFollow(): void {
  query('#xlinks-back', HTMLButtonElement).addEventListener('click', () => {
    if (!back) return;
    const { board, card } = back;
    back = null;
    void goToSheet(board, card);
  });
}

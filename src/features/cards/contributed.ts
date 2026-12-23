// How a card an AI agent added is marked where it shows (docs/proposals/
// contributed-cards.md section 2): the band's content on the card, and a small
// label where the card is only a row. Fixed markup, no user text.

/** The spark icon and the word, inside the card's band and the row label. */
export const CONTRIBUTED_HTML =
  '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1.8c.5 3 2.2 4.7 5.2 5.2-3 .5-4.7 2.2-5.2 5.2-.5-3-2.2-4.7-5.2-5.2 3-.5 4.7-2.2 5.2-5.2z"/></svg>' +
  '<span>Contributed</span>';

/** The label at the end of a contributed card's row (peek list, search results). */
export function contributedTag(): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = 'from-tag';
  el.innerHTML = CONTRIBUTED_HTML;
  return el;
}

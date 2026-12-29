// The pin on a card's bottom edge for its links to other boards
// (docs/proposals/links-between-sheets.md, round 5, mockups 33a and 34), and
// the preview that shows while it is pointed at.
import { commonWay } from '../../crosslinks/card-links';
import type { CardLink } from '../../crosslinks/card-links';
import type { Card } from '../../schema/types';
import { cardById, store } from '../../store/store';
import { query } from '../../util/dom';
import { canLink, farCard, linksOf, WAY_ICON } from './view';

export const PIN_HTML =
  '<button class="xl-pin" type="button"><svg viewBox="0 0 14 14" aria-hidden="true"><path/></svg><span></span></button>';

const PLUS = 'M7 3v8M3 7h8';
/** Links the preview names before it counts the rest. */
const PREVIEWED = 3;

const SAYS = { out: 'Links to', in: 'Linked from', both: 'Linked with', none: 'Linked with' };

function describe(links: readonly CardLink[]) {
  const [first] = links;
  if (!first)
    return { kind: 'none', icon: PLUS, text: 'Link', label: 'Link to a card on another board' };
  const cards = links.map((l) => farCard(l.far));
  const gone = cards.every((c) => c.gone);
  // A deleted card's title would strike through a pin whose other links work.
  const shown = (gone ? undefined : cards.find((c) => !c.gone)) ?? farCard(first.far);
  const text = shown.title + (links.length > 1 ? ' +' + (links.length - 1) : '');
  const label =
    links.length > 1
      ? links.length + ' links to other boards, ' + shown.title + ' first. Show them.'
      : gone
        ? 'Link to a deleted card, ' + shown.title + '. Show it.'
        : `${SAYS[first.way]} ${shown.num} ${shown.title} on ${shown.board}. Show it.`;
  return { kind: gone ? 'gone' : 'link', icon: WAY_ICON[commonWay(links)], text, label };
}

/** Draws the card's pin. */
export function renderPin(el: HTMLElement, card: Card): void {
  // Every card element has the pin (createCardEl).
  const pin = el.querySelector('.xl-pin') as HTMLElement;
  const { kind, icon, text, label } = describe(linksOf(card.id));
  pin.hidden = kind === 'none' && !canLink();
  const sig = kind + icon + label;
  if (pin.dataset.sig === sig) return;
  pin.dataset.sig = sig;
  pin.dataset.kind = kind;
  pin.setAttribute('aria-label', label);
  // Each pin has one path and one span (PIN_HTML).
  (pin.querySelector('path') as SVGPathElement).setAttribute('d', icon);
  (pin.querySelector('span') as HTMLElement).textContent = text;
}

/** Draws every card's pin: the links, or a card or a board they name, changed. */
export function renderPins(): void {
  store.state.cards.forEach((c) => {
    const el = store.cardEls.get(c.id);
    if (el) renderPin(el, c);
  });
}

// ---------------------------------------------------------------- preview

const tip = (): HTMLElement => query('#xlinks-tip', HTMLElement);

function make(tag: string, cls: string, text: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
}

function preview(links: readonly CardLink[]): HTMLElement[] {
  const rows = links.slice(0, PREVIEWED).map((l) => {
    const far = farCard(l.far);
    const row = make('div', far.gone ? 'gone' : '', '');
    const name = make('div', '', '');
    name.append(make('span', '', '#' + far.num), ' ', make('b', '', far.title));
    row.append(make('span', '', (l.label ? l.label + ' \u00b7 ' : '') + far.board), name);
    if (far.gone) row.append(make('span', '', 'This card was deleted.'));
    return row;
  });
  const more = links.length - rows.length;
  if (more) rows.push(make('div', '', more + ' more'));
  return rows;
}

export function hidePreview(): void {
  tip().hidden = true;
}

function showPreview(pin: HTMLElement): void {
  const card = cardById((pin.closest('.card') as HTMLElement).dataset.id as string);
  const links = card ? linksOf(card.id) : [];
  if (!links.length || !query('#xlinks', HTMLElement).hidden) return;
  const el = tip();
  el.replaceChildren(...preview(links));
  el.hidden = false;
  const r = pin.getBoundingClientRect();
  const below = r.bottom + 6;
  const y = below + el.offsetHeight <= window.innerHeight - 8 ? below : r.top - el.offsetHeight - 6;
  el.style.left =
    Math.round(Math.max(8, Math.min(r.left, window.innerWidth - el.offsetWidth - 8))) + 'px';
  el.style.top = Math.round(y) + 'px';
}

export function initPins(): void {
  const layer = query('#cards', HTMLElement);
  const pinAt = (t: EventTarget | null): HTMLElement | null =>
    t instanceof Element ? t.closest<HTMLElement>('.xl-pin') : null;
  layer.addEventListener('pointerover', (e) => {
    const pin = pinAt(e.target);
    // A finger opens the panel at once.
    if (pin && e.pointerType === 'mouse') showPreview(pin);
    else hidePreview();
  });
  layer.addEventListener('pointerleave', hidePreview);
  layer.addEventListener('focusin', (e) => {
    const pin = pinAt(e.target);
    if (pin?.matches(':focus-visible')) showPreview(pin);
  });
  layer.addEventListener('focusout', hidePreview);
}

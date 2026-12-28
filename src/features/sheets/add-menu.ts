// "Add a sheet": a new empty one, or a board that is in no grouping. Opened
// from the sheet menu and from a grouping's row in the boards list.
import { cardCount, groupOf, sortedBoards } from '../../store/store';
import { addEmptySheet, bringIn } from './actions';
import { nameForm } from './dom';
import { closePopup, fillPopup, heading, openPopup, rowButton, separator } from './popup';

/** Opens the menu. `done` runs when a choice was made, to close what it was opened from. */
export function openAddMenu(
  group: string,
  anchor: HTMLElement,
  at: (width: number) => { x: number; y: number },
  done: () => void,
): void {
  const finish = (): void => {
    closePopup('sheet-sub');
    done();
  };
  const ask = (): void => {
    fillPopup('sheet-sub', [
      nameForm(
        '',
        'Name of the new sheet',
        'Add',
        (name) => {
          finish();
          void addEmptySheet(group, name);
        },
        () => closePopup('sheet-sub', true),
      ),
    ]);
  };
  const free = sortedBoards().filter((b) => !groupOf(b.id));
  openPopup(
    'sheet-sub',
    anchor,
    [
      rowButton({ key: 'new', icon: 'sheet', label: 'New empty sheet', run: ask }),
      ...(free.length ? [separator(), heading('Bring in a board')] : []),
      ...free.map((b) =>
        rowButton({
          key: 'b-' + b.id,
          icon: 'board',
          label: b.name,
          right: String(cardCount(b)),
          run: () => {
            finish();
            void bringIn(group, b.id);
          },
        }),
      ),
    ],
    at,
    'Add a sheet',
  );
}

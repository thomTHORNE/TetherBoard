// What the lock's controls say: about the board, or about one sheet of a board
// (docs/proposals/board-sheets.md section 2). Pure: no DOM, no state.

export interface LockWords {
  chip: string;
  row: string;
  foot: string;
  note: string;
  comments: string;
  /** The tooltip of Read; null when a locked board needs none. */
  tip: { title: string; text: string } | null;
}

/** `sheet`: the open board's place in a grouping, if it is in one; `others`: whether that has more sheets. */
export function lockWords(
  locked: boolean,
  sheet: { name: string; board: string; others: boolean } | null,
): LockWords {
  if (!sheet)
    return {
      chip: 'Locked for everyone',
      row: locked ? 'Edit (unlock the board)' : 'Read (lock the board)',
      foot: 'Locked for everyone: Make and Arrange are off until Edit',
      note: 'The board is locked',
      comments: 'Locked for everyone. Switch to Edit to comment.',
      tip: locked
        ? null
        : {
            title: 'Lock the board for everyone',
            text: 'Nobody can change it until someone switches back to Edit. Anyone who can edit can unlock.',
          },
    };
  const stay = sheet.others ? ` The other sheets of ${sheet.board} stay open.` : '';
  return {
    chip: 'Sheet locked',
    row: locked ? 'Edit (unlock this sheet)' : 'Read (lock this sheet)',
    foot: 'Sheet locked: Make and Arrange are off until Edit',
    note: 'This sheet is locked',
    comments: 'Sheet locked. Switch to Edit to comment.',
    tip: {
      title: locked ? `${sheet.name} is locked for everyone` : 'Lock this sheet for everyone',
      text: `Nobody can change this sheet until someone switches back to Edit.${stay}`,
    },
  };
}

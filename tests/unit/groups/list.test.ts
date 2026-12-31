// What the sheets interface asks of a grouping (docs/proposals/board-sheets.md
// section 2): the boards list, the suggested names and each change.
import { describe, expect, it } from 'vitest';
import {
  applyForm,
  listEntries,
  moveSheet,
  renameSheet,
  sheetAfter,
  suggestBoardName,
  suggestSheetName,
  withoutSheet,
} from '../../../src/groups/groups';

const sheet = (id: string, name = id) => ({ id, name });
const group = (...ids: string[]) =>
  Object.freeze({ id: 'g', name: 'Auburn', createdAt: 5, sheets: ids.map((i) => sheet(i)) });
const ids = (g: { sheets: { id: string }[] }) => g.sheets.map((s) => s.id).join('');

describe('listEntries', () => {
  const boards = ['s', 'v', 'x', 'a'].map((id) => ({ id }));

  it('puts a grouping where its first listed sheet stood, once, with its own sheet order', () => {
    const g = group('a', 'v');
    expect(listEntries(boards, [g])).toEqual([
      { board: { id: 's' } },
      { group: g },
      { board: { id: 'x' } },
    ]);
  });

  it('leaves out a grouping with no sheets', () => {
    expect(listEntries(boards, [group()])).toEqual(boards.map((board) => ({ board })));
  });
});

describe('sheetAfter', () => {
  const g = new Map([['g', group('a', 'b', 'c')]]);
  it.each([
    ['a', 'b'],
    ['c', 'b'],
    ['x', undefined],
  ])('after %s: %s', (gone, next) => {
    expect(sheetAfter(g, (id) => id !== gone, gone)).toBe(next);
  });

  it('skips sheets whose board is gone too', () => {
    expect(sheetAfter(g, (id) => id === 'a', 'b')).toBe('a');
    expect(sheetAfter(g, () => false, 'b')).toBeUndefined();
  });
});

describe('changes', () => {
  it('takes out and renames one sheet', () => {
    expect(ids(withoutSheet(group('a', 'b', 'c'), 'b'))).toBe('ac');
    expect(renameSheet(group('a', 'b'), 'b', 'New').sheets).toEqual([
      sheet('a'),
      sheet('b', 'New'),
    ]);
  });

  it.each([
    ['c', 'a', 'cab'],
    ['a', 'c', 'bac'],
    ['a', null, 'bca'],
    ['a', 'gone', 'bca'],
    ['a', 'a', 'abc'],
    ['gone', 'a', 'abc'],
  ])('moves %s before %s: %s', (id, before, after) => {
    expect(ids(moveSheet(group('a', 'b', 'c'), id, before))).toBe(after);
  });

  it('a form keeps a sheet it never showed, and drops one it unticked', () => {
    const out = applyForm(group('a', 'b', 'new'), 'X', [sheet('c'), sheet('a', 'A')], ['a', 'b']);
    expect(out.name).toBe('X');
    expect(out.sheets).toEqual([sheet('c'), sheet('a', 'A'), sheet('new')]);
  });
});

describe('suggested names', () => {
  it.each([
    ['Auburn [visual]', 'Auburn', 'Visual'],
    ['Auburn[ data model ] ', 'Auburn', 'Data model'],
    ['Suntorn', 'Suntorn', 'Suntorn'],
    ['[draft]', '[draft]', '[draft]'],
    ['Plan []', 'Plan []', 'Plan []'],
  ])('%s: board %s, sheet %s', (name, board, sheetName) => {
    expect(suggestBoardName(name)).toBe(board);
    expect(suggestSheetName(name, board)).toBe(sheetName);
  });

  it('keeps the whole name under another board’s name', () => {
    expect(suggestSheetName('Suntorn', 'Auburn')).toBe('Suntorn');
    expect(suggestSheetName('Suntorn [api]', 'Auburn')).toBe('Suntorn [api]');
    expect(suggestSheetName('auburn [visual]', ' Auburn ')).toBe('Visual');
  });
});

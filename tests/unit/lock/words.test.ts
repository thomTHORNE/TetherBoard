import { describe, expect, it } from 'vitest';
import { lockWords } from '../../../src/lock/words';

describe('lockWords', () => {
  it('speaks of the board when it is in no grouping, with no tooltip while locked', () => {
    expect(lockWords(false, null).row).toBe('Read (lock the board)');
    expect(lockWords(false, null).tip?.title).toBe('Lock the board for everyone');
    expect(lockWords(true, null)).toMatchObject({ chip: 'Locked for everyone', tip: null });
  });

  it('speaks of the sheet, and says the others stay open only when there are others', () => {
    const at = { name: 'Architecture', board: 'Auburn', others: true };
    expect(lockWords(true, at)).toMatchObject({
      chip: 'Sheet locked',
      row: 'Edit (unlock this sheet)',
      tip: {
        title: 'Architecture is locked for everyone',
        text: 'Nobody can change this sheet until someone switches back to Edit. The other sheets of Auburn stay open.',
      },
    });
    expect(lockWords(true, { ...at, others: false }).tip?.text).not.toContain('other sheets');
  });
});

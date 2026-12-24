// Turns and day lines in a conversation (docs/proposals/card-comments.md section 2).
import { describe, expect, it } from 'vitest';
import { timeText, turnsOf } from '../../../src/comments/turns';
import { comment, mine } from './fixtures';

// Local times, as the viewer reads them.
const at = (day: number, h: number, m = 0, year = 2026): number =>
  new Date(year, 11, day, h, m).getTime();
const NOW = at(24, 15);
const read = (...cs: Parameters<typeof turnsOf>[0]) =>
  turnsOf(cs, NOW).map((t) => [t.day, t.by, t.time, t.comments.map((c) => c.id).join()]);

describe('turnsOf', () => {
  it('gives the name and time once per turn, with no line for a conversation of today', () => {
    expect(
      read(
        mine('a', at(24, 9, 5)),
        mine('b', at(24, 9, 7)),
        comment('c', at(24, 10)),
        mine('d', at(24, 11)),
      ),
    ).toEqual([
      [null, 'author', '09:05', 'a,b'],
      [null, 'contributor', '10:00', 'c'],
      [null, 'author', '11:00', 'd'],
    ]);
  });

  it('draws a line where the day changes, and starts a turn there', () => {
    expect(
      read(
        mine('a', at(20, 9, 0, 2025)),
        mine('b', at(21, 9)),
        mine('c', at(23, 9)),
        mine('d', at(24, 9)),
        comment('e', at(24, 9)),
      ),
    ).toEqual([
      ['Sat 20 Dec 2025', 'author', '09:00', 'a'],
      ['Mon 21 Dec', 'author', '09:00', 'b'],
      ['Yesterday', 'author', '09:00', 'c'],
      ['Today', 'author', '09:00', 'd'],
      [null, 'contributor', '09:00', 'e'],
    ]);
  });

  it('shows no time, and no day, for an unknown one', () => {
    expect(read(mine('a', 0), mine('b', at(24, 9)))).toEqual([[null, 'author', '', 'a,b']]);
    expect(timeText(0)).toBe('');
    expect(timeText(9e15)).toBe('');
  });

  it('is empty without comments', () => {
    expect(turnsOf([], NOW)).toEqual([]);
  });
});

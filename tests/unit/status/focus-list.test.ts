// focusCards: the sidebar's Focus list, the same set as `is:focus`.
import { expect, it } from 'vitest';
import type { Card } from '../../../src/schema/types';
import { focusCards } from '../../../src/status/status';

const card = (num: number, extra: Partial<Card> = {}): Card => ({
  id: 'c' + num,
  x: 0,
  y: 0,
  title: '',
  desc: '',
  done: false,
  tags: [],
  num,
  ...extra,
});

it('lists the cards whose own status is Focus, by number, and leaves the board order alone', () => {
  const cards = [
    card(9, { status: 'focus' }),
    card(2),
    card(3, { status: 'focus' }),
    card(4, { status: 'dropped' }),
    // Written by someone else: done beats focus, as everywhere.
    card(1, { status: 'focus', done: true }),
  ];
  expect(focusCards(cards).map((c) => c.num)).toEqual([3, 9]);
  expect(cards.map((c) => c.num)).toEqual([9, 2, 3, 4, 1]);
});

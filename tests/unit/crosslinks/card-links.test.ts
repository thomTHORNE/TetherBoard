// A card's links to other boards, seen from that card.
import { describe, expect, it } from 'vitest';
import {
  cardKey,
  commonWay,
  labelled,
  linksByCard,
  restyled,
  reversed,
} from '../../../src/crosslinks/card-links';
import type { CrosslinkEntry, LinkDir } from '../../../src/schema/types';

const end = (board: string, card: string) => ({ board, card, num: 1, title: card });
const link = (id: string, dir: LinkDir, label?: string): CrosslinkEntry => ({
  id,
  a: end('menu', 'rolls'),
  b: end('opening', 'breakfast'),
  dir,
  ...(label ? { label } : {}),
  createdAt: 1,
});

describe('linksByCard', () => {
  it('lists each link at both cards, from each one’s side, in order', () => {
    const map = linksByCard([link('1', 'forward', 'needed for'), link('2', 'both')]);
    expect(map.get(cardKey('menu', 'rolls'))).toEqual([
      { id: '1', way: 'out', far: end('opening', 'breakfast'), label: 'needed for' },
      { id: '2', way: 'both', far: end('opening', 'breakfast') },
    ]);
    expect(map.get(cardKey('opening', 'breakfast'))?.map((l) => [l.way, l.far.card])).toEqual([
      ['in', 'rolls'],
      ['both', 'rolls'],
    ]);
    expect(linksByCard([link('3', 'none')]).get(cardKey('menu', 'rolls'))?.[0]?.way).toBe('none');
  });

  it('does not mix up cards of the same id on two boards', () => {
    const same = { ...link('1', 'forward'), b: end('opening', 'rolls') };
    const map = linksByCard([same]);
    expect(map.get(cardKey('menu', 'rolls'))).toHaveLength(1);
    expect(map.get(cardKey('opening', 'rolls'))?.[0]?.way).toBe('in');
  });
});

it('commonWay is the shared way, else both', () => {
  const ways = (...dirs: LinkDir[]) =>
    commonWay(
      linksByCard(dirs.map((d, i) => link(String(i), d))).get(cardKey('menu', 'rolls')) ?? [],
    );
  expect(ways('forward', 'forward')).toBe('out');
  expect(ways('forward', 'none')).toBe('both');
});

it('reversed swaps the cards, and gives a link without an arrow one', () => {
  const l = link('1', 'forward');
  expect(reversed(l)).toEqual({ ...l, a: l.b, b: l.a });
  expect(reversed(link('1', 'none')).dir).toBe('forward');
  expect(reversed(link('1', 'both')).dir).toBe('both');
});

it('restyled goes one-way, two-way, none and round again', () => {
  expect(restyled(link('1', 'forward')).dir).toBe('both');
  expect(restyled(link('1', 'both')).dir).toBe('none');
  expect(restyled(link('1', 'none')).dir).toBe('forward');
});

it('labelled trims, cuts at 60, and drops a blank label', () => {
  expect(labelled(link('1', 'forward'), ' ' + 'x'.repeat(70)).label).toBe('x'.repeat(60));
  expect(labelled(link('1', 'forward', 'old'), '  ')).not.toHaveProperty('label');
});

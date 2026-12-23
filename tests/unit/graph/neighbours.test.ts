// neighbours: the sidebar's link rows (docs/proposals/links-focus-sidebar.md).
import { describe, expect, it } from 'vitest';
import type { Link } from '../../../src/schema/types';
import { neighbours } from './subject';

const link = (id: string, a: string, b: string, dir: Link['dir'] = 'forward'): Link => ({
  id,
  a,
  b,
  dir,
});
const ids = (links: Link[], card: string) => {
  const n = neighbours(links, card);
  const flat = (rows: typeof n.out) => rows.map((r) => r.link.id + ':' + r.card);
  return { out: flat(n.out), in: flat(n.in), loose: flat(n.loose) };
};

describe('neighbours', () => {
  it('splits links by direction as the card sees them, in the board order', () => {
    const links = [
      link('l1', 'x', 'a'),
      link('l2', 'b', 'x'),
      link('l3', 'x', 'c', 'both'),
      link('l4', 'd', 'x', 'none'),
      link('l5', 'x', 'e'),
      link('l6', 'a', 'b'),
    ];
    expect(ids(links, 'x')).toEqual({
      out: ['l1:a', 'l5:e'],
      in: ['l2:b'],
      loose: ['l3:c', 'l4:d'],
    });
  });

  it('keeps a row per link when two cards have several (pins)', () => {
    expect(ids([link('l1', 'x', 'a'), link('l2', 'x', 'a'), link('l3', 'a', 'x')], 'x')).toEqual({
      out: ['l1:a', 'l2:a'],
      in: ['l3:a'],
      loose: [],
    });
  });

  it('is empty for a card without links', () => {
    expect(ids([link('l1', 'a', 'b')], 'x')).toEqual({ out: [], in: [], loose: [] });
  });
});

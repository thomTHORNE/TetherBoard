// The lens (docs/workflow-map.md row 5): which cards and frames fade back.
import { describe, expect, it } from 'vitest';
import { LENSES, lensFaded, parseLens } from '../../../src/status/status';
import type { Card, Frame, Link } from '../../../src/schema/types';

const card = (id: string, extra: Record<string, unknown> = {}): Card =>
  ({ id, x: 0, y: 0, title: id, desc: '', done: false, tags: [], num: 1, ...extra }) as Card;
const frame = (id: string, cards: string[], extra: Record<string, unknown> = {}): Frame =>
  ({ id, title: id, x: 0, y: 0, w: 320, h: 180, cards, ...extra }) as Frame;
const link = (a: string, b: string): Link => ({ id: a + b, a, b, dir: 'none' }) as Link;
const ids = (s: ReadonlySet<string>): string[] => [...s].sort();

describe('parseLens', () => {
  it('reads the three lenses', () => {
    expect(LENSES).toEqual(['all', 'current', 'focus']);
    LENSES.forEach((l) => expect(parseLens(l)).toBe(l));
  });
  it('anything else is All', () => {
    [null, '', 'Focus', 'none', '{"lens":"focus"}'].forEach((raw) =>
      expect(parseLens(raw)).toBe('all'),
    );
  });
});

describe('lensFaded', () => {
  const cards = [
    card('a'),
    card('b', { done: true }),
    card('c', { status: 'focus' }),
    card('d', { status: 'dropped' }),
    card('e'),
    card('f'),
  ];
  const links = [link('a', 'b'), link('a', 'c'), link('c', 'e'), link('d', 'e')];

  it('All fades nothing', () => {
    const r = lensFaded('all', cards, [], links);
    expect(ids(r.cards)).toEqual([]);
    expect(ids(r.frames)).toEqual([]);
    expect(r.noFocus).toBe(false);
  });

  it('Current fades done and dropped cards', () => {
    const r = lensFaded('current', cards, [], links);
    expect(ids(r.cards)).toEqual(['b', 'd']);
    expect(r.noFocus).toBe(false);
  });

  it('Current fades Done and Dropped frames with all their cards', () => {
    const frames = [
      frame('F1', ['a'], { status: 'done' }),
      frame('F2', ['e'], { status: 'dropped' }),
      frame('F3', ['f'], { status: 'focus' }),
    ];
    const r = lensFaded('current', cards, frames, links);
    expect(ids(r.cards)).toEqual(['a', 'b', 'd', 'e']);
    expect(ids(r.frames)).toEqual(['F1', 'F2']);
  });

  it('Focus keeps Focus cards and their direct neighbours bright', () => {
    const r = lensFaded('focus', cards, [], links);
    // c links to a and e; b and d are two steps away; f has no link.
    expect(ids(r.cards)).toEqual(['b', 'd', 'f']);
    expect(r.noFocus).toBe(false);
  });

  it('Focus keeps a Focus frame, its cards and their neighbours bright', () => {
    const plain = cards.map((c) => card(c.id));
    const frames = [frame('F1', ['d']), frame('F2', ['b'], { status: 'focus' })];
    const r = lensFaded('focus', plain, frames, links);
    // b is in the Focus frame; a links to b.
    expect(ids(r.cards)).toEqual(['c', 'd', 'e', 'f']);
    expect(ids(r.frames)).toEqual(['F1']);
  });

  it('Focus keeps a frame bright when one of its cards is bright', () => {
    const frames = [frame('F1', ['e', 'f']), frame('F2', ['b', 'd'])];
    const r = lensFaded('focus', cards, frames, links);
    expect(ids(r.frames)).toEqual(['F2']);
  });

  it('Focus with nothing in focus fades nothing and says so', () => {
    const plain = cards.map((c) => card(c.id));
    const r = lensFaded('focus', plain, [frame('F1', ['a'])], links);
    expect(ids(r.cards)).toEqual([]);
    expect(ids(r.frames)).toEqual([]);
    expect(r.noFocus).toBe(true);
  });

  it('a card in two frames takes the first frame that lists it', () => {
    const frames = [frame('F1', ['f']), frame('F2', ['f'], { status: 'dropped' })];
    expect(ids(lensFaded('current', cards, frames, links).cards)).toEqual(['b', 'd']);
  });

  it('changes nothing it is given', () => {
    const frames = [frame('F1', ['a'], { status: 'done' })];
    const before = JSON.stringify([cards, frames, links]);
    lensFaded('current', cards, frames, links);
    lensFaded('focus', cards, frames, links);
    expect(JSON.stringify([cards, frames, links])).toBe(before);
  });
});

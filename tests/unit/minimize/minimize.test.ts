import { describe, expect, it } from 'vitest';
import {
  minimizedRecord,
  parseMinimized,
  routeLinks,
  tileSummary,
} from '../../../src/minimize/minimize';
import type { Card, Frame, Link, Tag } from '../../../src/schema/types';

const tag = (prop: 'type' | 'custom', label: string, color = '#888'): Tag => ({
  id: prop + label,
  prop,
  label,
  color,
});
const card = (id: string, tags: Tag[] = [], done = false): Card => ({
  id,
  x: 0,
  y: 0,
  title: id,
  desc: '',
  done,
  tags,
  num: 1,
});
const frame = (id: string, cards: string[]): Frame => ({
  id,
  title: id,
  x: 0,
  y: 0,
  w: 1,
  h: 1,
  cards,
});
const link = (id: string, a: string, b: string, dir: Link['dir'] = 'forward'): Link => ({
  id,
  a,
  b,
  dir,
});

describe('parseMinimized', () => {
  it('reads a stored record', () => {
    expect(parseMinimized('{"min":["f1","f2"],"chip":["f2"]}')).toEqual({
      min: ['f1', 'f2'],
      chip: ['f2'],
    });
  });

  it('counts anything unreadable as nothing minimized', () => {
    for (const raw of [null, '', 'nope', '42', '[]', 'null', '{"min":"f1"}'])
      expect(parseMinimized(raw)).toEqual({ min: [], chip: [] });
  });

  it('keeps only string ids, once each', () => {
    expect(parseMinimized('{"min":["f1",3,null,"f1"],"chip":[{}]}')).toEqual({
      min: ['f1'],
      chip: [],
    });
  });
});

describe('minimizedRecord', () => {
  it('drops frames the board no longer has', () => {
    expect(
      minimizedRecord(['f1', 'gone'], ['gone', 'f2'], [frame('f1', []), frame('f2', [])]),
    ).toEqual({
      min: ['f1'],
      chip: ['f2'],
    });
  });

  it('is null when nothing is left to remember', () => {
    expect(minimizedRecord([], [], [frame('f1', [])])).toBeNull();
    expect(minimizedRecord(['gone'], ['gone'], [])).toBeNull();
  });
});

describe('tileSummary', () => {
  const cards = new Map(
    [
      card('a', [tag('type', 'Risk', 'red')]),
      card('b', [tag('custom', 'x'), tag('type', 'Goal', 'green')], true),
      card('c', [tag('type', ' risk ', 'pink')], true),
      card('d'),
    ].map((c) => [c.id, c]),
  );

  it('counts cards and done cards, skipping ids with no card', () => {
    const s = tileSummary(frame('f', ['a', 'b', 'c', 'd', 'gone']), (id) => cards.get(id));
    expect(s.count).toBe(4);
    expect(s.done).toBe(2);
  });

  it('groups cards by their first type tag, most first, labels compared as the filter does', () => {
    const s = tileSummary(frame('f', ['b', 'a', 'c', 'd']), (id) => cards.get(id));
    expect(s.types).toEqual([
      { label: 'Risk', color: 'red', n: 2 },
      { label: 'Goal', color: 'green', n: 1 },
    ]);
  });

  it('is empty for an empty frame', () => {
    expect(tileSummary(frame('f', []), () => undefined)).toEqual({ count: 0, done: 0, types: [] });
  });
});

describe('routeLinks', () => {
  const tileOf =
    (inF1: string[], inF2: string[] = []) =>
    (id: string) =>
      inF1.includes(id) ? 'f1' : inF2.includes(id) ? 'f2' : null;

  it('leaves links alone while nothing is minimized', () => {
    const r = routeLinks([link('l1', 'a', 'b')], () => null);
    expect(r.get('l1')).toEqual({
      hidden: false,
      aTile: null,
      bTile: null,
      count: 1,
      drawnAs: 'l1',
      mixed: false,
    });
  });

  it('hides a link inside one minimized frame', () => {
    expect(routeLinks([link('l1', 'a', 'b')], tileOf(['a', 'b'])).get('l1')?.hidden).toBe(true);
  });

  it('moves an end in a minimized frame to its tile', () => {
    const r = routeLinks([link('l1', 'x', 'a')], tileOf(['a'])).get('l1');
    expect(r).toMatchObject({ hidden: false, aTile: null, bTile: 'f1', count: 1 });
  });

  it('merges links that join the same card and tile into the first, with a count', () => {
    const r = routeLinks(
      [link('l1', 'x', 'a'), link('l2', 'b', 'x'), link('l3', 'y', 'a'), link('l4', 'x', 'c')],
      tileOf(['a', 'b', 'c']),
    );
    expect(r.get('l1')).toMatchObject({ hidden: false, count: 3, drawnAs: 'l1', mixed: true });
    expect(r.get('l2')).toMatchObject({ hidden: true, drawnAs: 'l1' });
    expect(r.get('l4')).toMatchObject({ hidden: true, drawnAs: 'l1' });
    expect(r.get('l3')).toMatchObject({ hidden: false, count: 1, drawnAs: 'l3' });
  });

  it('marks a merged line mixed only when its links point different ways', () => {
    const same = routeLinks([link('l1', 'x', 'a'), link('l2', 'x', 'b')], tileOf(['a', 'b']));
    expect(same.get('l1')).toMatchObject({ count: 2, mixed: false });
    const both = routeLinks(
      [link('l1', 'x', 'a', 'both'), link('l2', 'b', 'x', 'both')],
      tileOf(['a', 'b']),
    );
    expect(both.get('l1')).toMatchObject({ count: 2, mixed: false });
    const kinds = routeLinks(
      [link('l1', 'x', 'a', 'none'), link('l2', 'x', 'b')],
      tileOf(['a', 'b']),
    );
    expect(kinds.get('l1')).toMatchObject({ count: 2, mixed: true });
  });

  it('joins two tiles with one line', () => {
    const r = routeLinks(
      [link('l1', 'a', 'p'), link('l2', 'q', 'b')],
      tileOf(['a', 'b'], ['p', 'q']),
    );
    expect(r.get('l1')).toMatchObject({ aTile: 'f1', bTile: 'f2', count: 2, hidden: false });
    expect(r.get('l2')).toMatchObject({ hidden: true, drawnAs: 'l1' });
  });
});

import { describe, expect, it } from 'vitest';
import {
  fitNames,
  minimizedRecord,
  parseMinimized,
  routeLinks,
  tileStyleOf,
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
      sum: [],
    });
  });

  it('counts anything unreadable as nothing minimized', () => {
    for (const raw of [null, '', 'nope', '42', '[]', 'null', '{"min":"f1"}'])
      expect(parseMinimized(raw)).toEqual({ min: [], chip: [], sum: [] });
  });

  it('keeps only string ids, once each', () => {
    expect(parseMinimized('{"min":["f1",3,null,"f1"],"chip":[{}]}')).toEqual({
      min: ['f1'],
      chip: [],
      sum: [],
    });
  });

  it('reads sum, the frames this viewer chose the summary for, and is [] when absent', () => {
    expect(parseMinimized('{"min":["f1"],"chip":[],"sum":["f2","f3"]}').sum).toEqual(['f2', 'f3']);
    expect(parseMinimized('{"min":["f1"],"chip":["f1"]}').sum).toEqual([]);
  });

  it('keeps only string ids in sum, once each; a sum that is no list is []', () => {
    expect(parseMinimized('{"sum":["f1",3,null,"f1",{}]}').sum).toEqual(['f1']);
    expect(parseMinimized('{"sum":"f1"}').sum).toEqual([]);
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

  it('includes sum, minus frames the board no longer has, when a fourth argument is given', () => {
    expect(minimizedRecord(['f1'], [], [frame('f1', []), frame('f2', [])], ['f2', 'gone'])).toEqual(
      { min: ['f1'], chip: [], sum: ['f2'] },
    );
  });

  it('leaves the sum key out when it is empty, so old records keep their shape', () => {
    const frames = [frame('f1', [])];
    for (const rec of [
      minimizedRecord(['f1'], [], frames),
      minimizedRecord(['f1'], [], frames, []),
      minimizedRecord(['f1'], [], frames, ['gone']),
    ]) {
      expect(rec).toEqual({ min: ['f1'], chip: [] });
      expect(rec && 'sum' in rec).toBe(false);
      expect(JSON.stringify(rec)).toBe('{"min":["f1"],"chip":[]}');
    }
  });

  it('remembers a summary choice even when nothing is minimized', () => {
    expect(minimizedRecord([], [], [frame('f1', [])], ['f1'])).toEqual({
      min: [],
      chip: [],
      sum: ['f1'],
    });
    expect(minimizedRecord([], [], [frame('f1', [])], ['gone'])).toBeNull();
  });

  it('round-trips through parseMinimized', () => {
    const rec = minimizedRecord(['f1'], ['f1'], [frame('f1', []), frame('f2', [])], ['f2']);
    expect(parseMinimized(JSON.stringify(rec))).toEqual({ min: ['f1'], chip: ['f1'], sum: ['f2'] });
  });
});

describe('tileStyleOf', () => {
  const withStatus = (id: string, status?: unknown): Frame =>
    ({ ...frame(id, []), ...(status === undefined ? {} : { status }) }) as Frame;
  const none = new Set<string>();

  it('defaults to a summary for active and focus frames', () => {
    expect(tileStyleOf(withStatus('f'), none, none)).toBe('summary');
    expect(tileStyleOf(withStatus('f', 'focus'), none, none)).toBe('summary');
  });

  it('defaults to a chip for done and dropped frames', () => {
    expect(tileStyleOf(withStatus('f', 'done'), none, none)).toBe('chip');
    expect(tileStyleOf(withStatus('f', 'dropped'), none, none)).toBe('chip');
  });

  it('treats a stored status that is not valid as active', () => {
    expect(tileStyleOf(withStatus('f', 'bogus'), none, none)).toBe('summary');
    expect(tileStyleOf(withStatus('f', 'active'), none, none)).toBe('summary');
  });

  it('lets an explicit chip choice win over the default', () => {
    for (const s of [undefined, 'focus', 'done', 'dropped'])
      expect(tileStyleOf(withStatus('f', s), new Set(['f']), none), String(s)).toBe('chip');
  });

  it('lets an explicit summary choice win over the default', () => {
    for (const s of [undefined, 'focus', 'done', 'dropped'])
      expect(tileStyleOf(withStatus('f', s), none, new Set(['f'])), String(s)).toBe('summary');
  });

  it('reads only its own frame in the choices', () => {
    expect(tileStyleOf(withStatus('f', 'done'), none, new Set(['g']))).toBe('chip');
    expect(tileStyleOf(withStatus('f'), new Set(['g']), none)).toBe('summary');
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

describe('fitNames (the matches line on a tile)', () => {
  const names = ['#11 Free tier limits', '#13 Seat minimum', '#14 Trial length'];
  const upTo = (n: number) => (text: string) => text.length <= n;

  it('names every match when they all fit', () => {
    expect(fitNames(names, upTo(100))).toBe(
      '#11 Free tier limits · #13 Seat minimum · #14 Trial length',
    );
  });

  it('names as many as fit, then counts the rest', () => {
    expect(fitNames(names, upTo(50))).toBe('#11 Free tier limits · #13 Seat minimum · +1 more');
    expect(fitNames(names, upTo(35))).toBe('#11 Free tier limits · +2 more');
  });

  it('keeps the first name when nothing fits, so the line can be cut short', () => {
    expect(fitNames(names, upTo(5))).toBe('#11 Free tier limits · +2 more');
    expect(fitNames(['#11 Free tier limits'], upTo(5))).toBe('#11 Free tier limits');
  });

  it('is empty without matches', () => {
    expect(fitNames([], upTo(100))).toBe('');
  });
});

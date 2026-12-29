// Links between boards (docs/proposals/links-between-sheets.md section 6):
// reading never fails or changes its source, and only a link without either
// card is left to clean up.
import { describe, expect, it } from 'vitest';
import {
  crosslinksFrom,
  linkKey,
  orphans,
  withCurrentCards,
} from '../../../src/crosslinks/crosslinks';
import { cleanCrosslink } from '../../../src/schema/crosslink';
import type { CrosslinkDoc } from '../../../src/schema/types';

const end = (board: string, card: string, num = 1, title = card) => ({ board, card, num, title });
const link = (over: Partial<CrosslinkDoc> = {}): CrosslinkDoc => ({
  a: end('menu', 'rolls', 7, 'Bake the rolls'),
  b: end('opening', 'breakfast', 3, 'Breakfast'),
  dir: 'forward',
  label: 'needed for',
  createdAt: 5,
  ...over,
});
const freeze = <T>(v: T): T => {
  if (v && typeof v === 'object') Object.values(Object.freeze(v)).forEach(freeze);
  return v;
};

describe('cleanCrosslink', () => {
  it('returns a clean link unchanged, key order included', () => {
    const l = freeze(link());
    expect(JSON.stringify(cleanCrosslink(l))).toBe(JSON.stringify(l));
  });

  it('repairs what it can, and unknown keys go', () => {
    const src = freeze({
      a: { board: 'menu', card: 'rolls', num: 2.5, title: ' ' + 'x'.repeat(90), pin: 'p' },
      b: { board: 'opening', card: 'breakfast' },
      dir: 'back',
      label: '  ' + 'y'.repeat(70),
      createdAt: '5',
      note: 1,
    });
    expect(cleanCrosslink(src)).toEqual({
      a: end('menu', 'rolls', 0, 'x'.repeat(80)),
      b: end('opening', 'breakfast', 0, ''),
      dir: 'none',
      label: 'y'.repeat(60),
      createdAt: 0,
    });
  });

  it.each(['  ', 5, null, undefined])('leaves out a label of %j', (label) => {
    expect(cleanCrosslink({ ...link(), label })).not.toHaveProperty('label');
  });

  it.each([
    null,
    undefined,
    0,
    'text',
    [],
    {},
    { ...link(), a: null },
    { ...link(), b: { board: 'opening' } },
    { ...link(), b: { board: '', card: 'x' } },
    { ...link(), b: { board: 'opening', card: 4 } },
    { ...link(), b: end('menu', 'other') },
  ])('takes %j as no link: an end is missing, or both are on one board', (src) => {
    expect(cleanCrosslink(src)).toBeNull();
  });

  it('does not throw on values that String() cannot convert', () => {
    const bad = JSON.parse('{"toString":1,"valueOf":1}') as unknown;
    const src = { ...link(), label: bad, createdAt: bad, a: { ...link().a, num: bad, title: bad } };
    expect(cleanCrosslink(src)?.a).toEqual(end('menu', 'rolls', 0, ''));
  });
});

describe('crosslinksFrom', () => {
  it('lists the usable links, oldest first, a tie by id', () => {
    const got = crosslinksFrom([
      ['young', link({ createdAt: 9 })],
      ['b', link()],
      ['broken', {}],
      ['a', link()],
    ]);
    expect([...got.keys()]).toEqual(['a', 'b', 'young']);
    expect(got.get('a')).toEqual({ id: 'a', ...link() });
  });
});

describe('withCurrentCards', () => {
  it('takes the number and title of cards that exist, and keeps those of a card that is gone', () => {
    const got = withCurrentCards(link(), (board) =>
      board === 'menu' ? { num: 8, title: 'Bake them' } : undefined,
    );
    expect(got).toEqual(link({ a: end('menu', 'rolls', 8, 'Bake them') }));
  });
});

describe('orphans', () => {
  it('are the links whose two cards are both gone', () => {
    const links = crosslinksFrom([
      ['both', link()],
      ['one', link({ b: end('opening', 'kept') })],
      ['whole', link({ a: end('menu', 'kept'), b: end('opening', 'kept') })],
    ]);
    expect(orphans(links, (_, card) => card === 'kept')).toEqual(['both']);
  });
});

describe('linkKey', () => {
  it('is the same for the same cards, direction and label, whatever the rest', () => {
    const other = link({ a: end('menu', 'rolls', 1, 'Old'), createdAt: 99 });
    expect(linkKey(other)).toBe(linkKey(link()));
    expect(linkKey(link({ dir: 'both' }))).not.toBe(linkKey(link()));
    expect(linkKey(link({ label: 'other' }))).not.toBe(linkKey(link()));
    expect(linkKey(link({ b: end('opening', 'x') }))).not.toBe(linkKey(link()));
  });
});

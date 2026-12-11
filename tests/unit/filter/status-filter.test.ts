// Status keys in the filter (docs/specs/status.md section 3). Calls src/filter/filter.ts
// directly: the other tests in this folder replay v1.
import { describe, expect, it } from 'vitest';
import { matchesFilter, statusOptions } from '../../../src/filter/filter';
import type { Card } from '../../../src/schema/types';

const card = (extra: Record<string, unknown> = {}): Card =>
  ({ id: 'a', x: 0, y: 0, title: 'T', desc: '', done: false, tags: [], num: 1, ...extra }) as Card;
const keysOf = (...k: string[]): ReadonlySet<string> => new Set(k);

describe('matchesFilter: status keys', () => {
  const cases: [string, Card, string][] = [
    ['an open card', card(), 'active'],
    ['a done card', card({ done: true }), 'done'],
    ['a focus card', card({ status: 'focus' }), 'focus'],
    ['a dropped card', card({ status: 'dropped' }), 'dropped'],
  ];

  it.each(cases)('%s matches only its own is: key (%s)', (_n, c, own) => {
    for (const s of ['focus', 'active', 'done', 'dropped'])
      expect(matchesFilter(c, keysOf('is:' + s)), `is:${s}`).toBe(s === own);
  });

  it('uses the effective status when done and a status are both stored', () => {
    const both = card({ done: true, status: 'focus' });
    expect(matchesFilter(both, keysOf('is:done'))).toBe(true);
    expect(matchesFilter(both, keysOf('is:focus'))).toBe(false);
    const dropped = card({ done: true, status: 'dropped' });
    expect(matchesFilter(dropped, keysOf('is:dropped'))).toBe(true);
    expect(matchesFilter(dropped, keysOf('is:done'))).toBe(false);
  });

  it('counts an invalid stored status as active', () => {
    expect(matchesFilter(card({ status: 'bogus' }), keysOf('is:active'))).toBe(true);
  });

  it('matches when any key matches, status or tag', () => {
    const c = card({
      status: 'focus',
      tags: [{ id: 't', prop: 'custom', label: 'x', color: '#aabbcc' }],
    });
    expect(matchesFilter(c, keysOf('is:done', 'is:focus'))).toBe(true);
    expect(matchesFilter(c, keysOf('is:done', 'custom:x'))).toBe(true);
    expect(matchesFilter(c, keysOf('is:done', 'custom:y'))).toBe(false);
    expect(matchesFilter(card({ tags: c.tags }), keysOf('is:focus', 'custom:x'))).toBe(true);
  });

  it('matches a card with no tags, and ignores unknown is: keys', () => {
    expect(matchesFilter(card({ status: 'dropped' }), keysOf('is:dropped'))).toBe(true);
    expect(matchesFilter(card(), keysOf('is:bogus'))).toBe(false);
    expect(matchesFilter(card(), keysOf('focus'))).toBe(false);
  });

  it('still matches nothing without keys', () => {
    expect(matchesFilter(card({ status: 'focus' }), keysOf())).toBe(false);
  });
});

describe('statusOptions', () => {
  const names = (input: string, keys: ReadonlySet<string> = keysOf()): string[] =>
    statusOptions(input, keys).map((o) => o.key);

  it('gives nothing for empty or blank input', () => {
    expect(names('')).toEqual([]);
    expect(names('   ')).toEqual([]);
  });

  it('shapes each option', () => {
    const [o] = statusOptions('foc', keysOf());
    expect(o).toMatchObject({ key: 'is:focus', prop: 'is', label: 'Focus' });
    expect(typeof o.color).toBe('string');
    expect(o.color).not.toBe('');
  });

  it('matches the start of the name, in STATUSES order', () => {
    expect(names('d')).toEqual(['is:done', 'is:dropped']);
    expect(names('do')).toEqual(['is:done']);
    expect(names('dr')).toEqual(['is:dropped']);
    expect(names('ac')).toEqual(['is:active']);
    expect(names('f')).toEqual(['is:focus']);
  });

  it('matches the start of "is:<name>" too, so "is" and "is:" list all four', () => {
    const all = ['is:focus', 'is:active', 'is:done', 'is:dropped'];
    expect(names('i')).toEqual(all);
    expect(names('is')).toEqual(all);
    expect(names('is:')).toEqual(all);
    expect(names('is:d')).toEqual(['is:done', 'is:dropped']);
    expect(names('is:fo')).toEqual(['is:focus']);
  });

  it('trims and lower-cases the input', () => {
    expect(names('  DO ')).toEqual(['is:done']);
    expect(names('IS:Foc')).toEqual(['is:focus']);
  });

  it('is a prefix match, not a substring match', () => {
    expect(names('ocus')).toEqual([]);
    expect(names('one')).toEqual([]);
    expect(names('x')).toEqual([]);
    expect(names('focused')).toEqual([]);
  });

  it('leaves out statuses already in the filter', () => {
    expect(names('d', keysOf('is:done'))).toEqual(['is:dropped']);
    expect(names('f', keysOf('is:focus'))).toEqual([]);
    expect(names('is:', keysOf('is:focus', 'is:dropped'))).toEqual(['is:active', 'is:done']);
  });

  it('does not change the set', () => {
    const keys = keysOf('is:done');
    statusOptions('d', keys);
    expect([...keys]).toEqual(['is:done']);
  });
});

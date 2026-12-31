// Groupings (docs/proposals/board-sheets.md section 3): reading never fails or
// changes its source, one board belongs to one grouping, and what is stored
// leaves out boards that are gone.
import { describe, expect, it } from 'vitest';
import { groupsFrom, groupToStore, visibleGroups } from '../../../src/groups/groups';
import { cleanGroup } from '../../../src/schema/group';

const sheet = (id: string, name = id) => ({ id, name });
const freeze = <T>(v: T): T => {
  if (v && typeof v === 'object') Object.values(Object.freeze(v)).forEach(freeze);
  return v;
};

describe('cleanGroup', () => {
  it('returns a clean grouping unchanged, key order included', () => {
    const g = freeze({ name: 'Auburn', createdAt: 5, sheets: [sheet('a', 'Visual'), sheet('b')] });
    expect(JSON.stringify(cleanGroup(g))).toBe(JSON.stringify(g));
  });

  it('drops unusable entries, keeps the first of a repeated board, and unknown keys go', () => {
    const src = freeze({
      name: '  Auburn ',
      createdAt: 1,
      note: 'x',
      sheets: [sheet('a', ' One '), null, 7, 'b', {}, { id: '' }, { id: 4 }, sheet('a', 'Two')],
    });
    expect(cleanGroup(src)).toEqual({ name: 'Auburn', createdAt: 1, sheets: [sheet('a', 'One')] });
  });

  it('gives blank names a fallback and cuts long ones to 80', () => {
    const g = cleanGroup({ name: ' ', sheets: [{ id: 'a' }, sheet('b', 'x'.repeat(90))] });
    expect(g.name).toBe('Untitled board');
    expect(g.sheets.map((s) => s.name)).toEqual(['Untitled sheet', 'x'.repeat(80)]);
  });

  it.each([null, undefined, 0, '', 'text', [], { sheets: {} }, { createdAt: '5' }])(
    'takes %j as an empty grouping',
    (src) => {
      expect(cleanGroup(src)).toEqual({ name: 'Untitled board', createdAt: 0, sheets: [] });
    },
  );

  it('does not throw on a name that String() cannot convert', () => {
    const name = JSON.parse('{"toString":1,"valueOf":1}') as unknown;
    expect(cleanGroup({ name, sheets: [{ id: 'a', name }] }).sheets).toEqual([
      sheet('a', 'Untitled sheet'),
    ]);
  });
});

describe('visibleGroups', () => {
  const all = () => true;
  const groups = (docs: Record<string, unknown>) => groupsFrom(Object.entries(docs));

  it('lists the oldest first, and gives a board claimed twice to the older one', () => {
    const got = visibleGroups(
      groups({
        young: { name: 'Young', createdAt: 2, sheets: [sheet('a'), sheet('b')] },
        old: { name: 'Old', createdAt: 1, sheets: [sheet('a')] },
      }),
      all,
    );
    expect(got.map((g) => [g.id, g.sheets.map((s) => s.id)])).toEqual([
      ['old', ['a']],
      ['young', ['b']],
    ]);
  });

  it('breaks a tie in age by id', () => {
    const doc = { name: 'G', createdAt: 1, sheets: [sheet('a')] };
    const got = visibleGroups(groups({ g2: doc, g1: doc }), all);
    expect(got.map((g) => [g.id, g.sheets.length])).toEqual([
      ['g1', 1],
      ['g2', 0],
    ]);
  });

  it('hides a missing board without forgetting it', () => {
    const map = groups({ g: { name: 'G', createdAt: 1, sheets: [sheet('gone'), sheet('a')] } });
    expect(visibleGroups(map, (id) => id === 'a')[0]?.sheets).toEqual([sheet('a')]);
    expect(map.get('g')?.sheets).toHaveLength(2);
  });
});

describe('groupToStore', () => {
  const g = { name: 'G', createdAt: 1, sheets: [sheet('gone'), sheet('a')] };
  it('leaves out boards that are gone', () => {
    expect(groupToStore(g, (id) => id === 'a')).toEqual({ ...g, sheets: [sheet('a')] });
  });
  it('is null when no sheet is left', () => {
    expect(groupToStore(g, () => false)).toBeNull();
  });
});

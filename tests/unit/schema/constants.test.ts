// Constants and storage keys are persisted behaviour (storage keys, db paths)
// or part of it (palette order picks the colour of the next tag): they keep the
// values v1 had.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CARD_W,
  IMG_MAX_W,
  IMG_W,
  MAX_W,
  MIN_W,
  PALETTE,
  TYPES,
} from '../../../src/schema/constants';
import {
  BOARDS_COLLECTION,
  CROSSLINKS_COLLECTION,
  GROUPS_COLLECTION,
  IMG_KEY,
  LAST_KEY,
  LOCAL_KEY,
  OLD_LOCAL_KEY,
  VIEW_KEY,
} from '../../../src/schema/keys';
import { useSnapshot } from '../shared/snapshot';

const snap = useSnapshot();

describe('constants', () => {
  it('PALETTE: nine colours, in v1 order', () => {
    snap.add(PALETTE);
    expect(PALETTE).toHaveLength(9);
    expect(PALETTE[0]).toBe('#7d7a75');
    for (const c of PALETTE) expect(c).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('TYPES: eight [name, colour] pairs, in v1 order', () => {
    snap.add(TYPES);
    expect(TYPES.map(([name]: readonly [string, string]) => name)).toEqual([
      'Goal',
      'Action',
      'Open question',
      'Decision',
      'Assumption',
      'Risk',
      'Context',
      'Branch',
    ]);
    for (const pair of TYPES) expect(pair).toHaveLength(2);
  });

  it.each([
    ['CARD_W', CARD_W, 264],
    ['MIN_W', MIN_W, 200],
    ['MAX_W', MAX_W, 720],
    ['IMG_MAX_W', IMG_MAX_W, 1400],
    ['IMG_W', IMG_W, 480],
  ])('%s is the documented value', (_name, actual, literal) => {
    expect(actual).toBe(literal);
  });
});

describe('storage keys and db path', () => {
  it.each([
    ['LOCAL_KEY', LOCAL_KEY, 'tether-boards-v2'],
    ['OLD_LOCAL_KEY', OLD_LOCAL_KEY, 'tether-board-v1'],
    ['VIEW_KEY', VIEW_KEY, 'tether-view-v2-'],
    ['LAST_KEY', LAST_KEY, 'tether-last-board'],
    ['IMG_KEY', IMG_KEY, 'tether-img-'],
  ])('%s is the documented value', (_name, actual, literal) => {
    expect(actual).toBe(literal);
  });

  it('BOARDS_COLLECTION is the collection v1 opens (v1 has no constant for it)', () => {
    expect(BOARDS_COLLECTION).toBe('boards');
    expect(GROUPS_COLLECTION).toBe('groups'); // added after v1 (row 27A)
    expect(CROSSLINKS_COLLECTION).toBe('crosslinks'); // added after v1 (row 28A)
    // Every db call in the app names the collection through the constant (or,
    // for the change inbox, through changesPath(), which builds on the same
    // 'boards/' prefix), so these are the only places the path can drift.
    const calls: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (path.endsWith('.ts') && !path.endsWith('.d.ts'))
          for (const m of readFileSync(path, 'utf8').matchAll(/\.collection\(([^)]*)\)/g))
            calls.push((m[1] as string).replace(/^changesPath\(.*/, 'changesPath'));
      }
    };
    walk(join(import.meta.dirname, '../../../src'));
    expect(calls.length).toBeGreaterThan(0);
    expect(new Set(calls)).toEqual(
      new Set(['BOARDS_COLLECTION', 'CROSSLINKS_COLLECTION', 'GROUPS_COLLECTION', 'changesPath']),
    );
  });
});

// Constants and storage keys must equal v1's values: they are persisted
// behaviour (storage keys, db paths) or part of it (palette order picks the
// colour of the next tag).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { V1_REFERENCE_PATH } from '../../support/v1-oracle/source';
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
  IMG_KEY,
  LAST_KEY,
  LOCAL_KEY,
  OLD_LOCAL_KEY,
  VIEW_KEY,
} from '../../../src/schema/keys';
import { expectSame, useV1 } from './helpers';

const v1 = useV1();

describe('constants', () => {
  it('PALETTE is v1 PALETTE: nine colours, same order', () => {
    expectSame(PALETTE, v1().get('PALETTE'));
    expect(PALETTE).toHaveLength(9);
    expect(PALETTE[0]).toBe('#7d7a75');
    for (const c of PALETTE) expect(c).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('TYPES is v1 TYPES: eight [name, colour] pairs, same order', () => {
    expectSame(TYPES, v1().get('TYPES'));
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
  ])('%s equals v1 and the documented value', (name, actual, literal) => {
    expect(actual).toBe(v1().get(name));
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
  ])('%s equals v1 and the documented value', (name, actual, literal) => {
    expect(actual).toBe(v1().get(name));
    expect(actual).toBe(literal);
  });

  it('BOARDS_COLLECTION is the collection v1 opens (v1 has no constant for it)', () => {
    expect(BOARDS_COLLECTION).toBe('boards');
    const source = readFileSync(V1_REFERENCE_PATH, 'utf8');
    // Every v1 db call names the collection with this literal.
    expect(source).toContain(".collection('boards')");
    expect(source).not.toMatch(/\.collection\((?!'boards')/);
  });
});

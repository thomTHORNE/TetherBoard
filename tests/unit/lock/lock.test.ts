// The board lock (docs/proposals/board-lock.md, workflow-map row 13A): only
// `"lock": true` locks; the lock is written last by every bodyOf() caller and
// never by a board without it; the merge picks it as one value; the change
// inbox's result keeps it.
import { describe, expect, it } from 'vitest';
import { lockOf } from '../../../src/lock/lock';
import { bodyOf, remoteBody } from '../../../src/schema/body';
import { clean } from '../../../src/schema/clean';
import type { BoardDoc, BoardMeta } from '../../../src/schema/types';
import { mergeBoards } from '../../../src/sync/merge';
import { applyChange } from '../../../src/changes/changes';
import type { Change } from '../../../src/changes/changes';

const BOARD = {
  cards: [{ id: 'c1', x: 1, y: 2, title: 'One', desc: '', done: false, tags: [], num: 1 }],
  seq: 1,
  frames: [],
  links: [],
};

describe('lockOf', () => {
  it('only `true` locks', () => {
    expect(lockOf({ ...BOARD, lock: true })).toBe(true);
  });

  it.each([
    ['no key', BOARD],
    ['false', { ...BOARD, lock: false }],
    ['the string "true"', { ...BOARD, lock: 'true' }],
    ['1', { ...BOARD, lock: 1 }],
    ['a list of switch names', { ...BOARD, lock: ['card.move'] }],
    ['an object', { ...BOARD, lock: { all: true } }],
    ['null', { ...BOARD, lock: null }],
    ['a body that is null', null],
    ['a body that is a string', 'lock'],
  ])('%s does not lock', (_what, doc) => {
    expect(lockOf(doc)).toBe(false);
  });
});

describe('bodyOf and the lock', () => {
  it('writes `"lock": true` as the last key when the body is locked', () => {
    const text = bodyOf('B', 5, { ...BOARD, lock: true });
    expect(text).toBe(JSON.stringify({ name: 'B', createdAt: 5, ...clean(BOARD), lock: true }));
    expect(Object.keys(JSON.parse(text) as object).at(-1)).toBe('lock');
  });

  it('writes it after the lanes', () => {
    const lanes = { ...BOARD, laneDir: 'down', lanes: [{ id: 'l1', title: 'Now', at: 40 }] };
    const keys = Object.keys(JSON.parse(bodyOf('B', 5, { ...lanes, lock: true })) as object);
    expect(keys.slice(-3)).toEqual(['laneDir', 'lanes', 'lock']);
  });

  it('a board without the lock saves byte-identical to before', () => {
    const before = JSON.stringify({ name: 'B', createdAt: 5, ...clean(BOARD) });
    expect(bodyOf('B', 5, BOARD)).toBe(before);
    expect(bodyOf('B', 5, { ...BOARD, lock: false })).toBe(before);
    expect(bodyOf('B', 5, { ...BOARD, lock: 'yes' })).toBe(before);
  });

  it('an explicit lock argument wins over the body (the open board passes its meta)', () => {
    expect(bodyOf('B', 5, BOARD, true)).toContain('"lock":true');
    expect(bodyOf('B', 5, { ...BOARD, lock: true }, false)).not.toContain('lock');
  });

  it('a stored document keeps its lock through remoteBody (the remote filter)', () => {
    const doc = { name: 'B', createdAt: 5, ...BOARD, lock: true };
    expect(remoteBody(doc)).toBe(bodyOf('B', 5, BOARD, true));
  });

  it('renaming a board that is not open keeps its lock (bodyOf of the stored body)', () => {
    const stored = JSON.parse(bodyOf('Old', 5, BOARD, true)) as unknown;
    expect(JSON.parse(bodyOf('New', 5, stored))).toMatchObject({ name: 'New', lock: true });
  });
});

describe('mergeBoards and the lock', () => {
  const doc = (lock?: true): BoardDoc =>
    ({ name: 'B', createdAt: 5, ...BOARD, ...(lock ? { lock } : {}) }) as BoardDoc;

  it.each(['local', 'remote'] as const)('locked on the remote side only (prefer %s)', (p) => {
    expect(mergeBoards(doc(), doc(), doc(true), p).lock).toBe(true);
  });

  it.each(['local', 'remote'] as const)('locked on the local side only (prefer %s)', (p) => {
    expect(mergeBoards(doc(), doc(true), doc(), p).lock).toBe(true);
  });

  it.each(['local', 'remote'] as const)('unlocked on the remote side only (prefer %s)', (p) => {
    expect(mergeBoards(doc(true), doc(true), doc(), p)).not.toHaveProperty('lock');
  });

  it('changed on both sides: the preferred side wins', () => {
    expect(mergeBoards(doc(), doc(true), doc(), 'local').lock).toBe(true);
    expect(mergeBoards(doc(true), doc(true), doc(), 'remote')).not.toHaveProperty('lock');
  });

  it('no lock anywhere: no `lock` key', () => {
    expect(mergeBoards(doc(), doc(), doc(), 'local')).not.toHaveProperty('lock');
  });
});

describe('applyChange keeps the lock in its meta', () => {
  it('the meta it returns still carries the lock', () => {
    const meta: BoardMeta = { name: 'B', createdAt: 5, lock: true };
    const change: Change = {
      id: 'ch1',
      at: '2026-12-23T10:00:00Z',
      note: '',
      ops: [{ op: 'patchCard', id: 'c1', set: { title: 'Two' } }],
    };
    const r = applyChange(clean(BOARD), meta, change);
    expect(r.ok && r.meta.lock).toBe(true);
  });
});

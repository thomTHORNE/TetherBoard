// The change document and its parts (docs/specs/changes.md sections 1 and 3):
// constants, paths, state, ordering, parseChange, and the bodies the app writes back.
import { describe, expect, it } from 'vitest';
import {
  ACK_DELETE_MS,
  MAX_BOARD_BYTES,
  MAX_OPS,
  NOTE_MAX,
  REJECT_KEEP_MS,
  appliedBody,
  changeState,
  changesPath,
  orderChanges,
  parseChange,
  rejectedBody,
} from '../../../src/changes/changes';
import { deepFreeze } from '../shared/common';
import { AT, type Raw } from './fixtures';

const rm = (id = 'c1'): Raw => ({ op: 'removeCard', id });
const doc = (extra: Raw = {}): Raw => ({ v: 1, at: AT, ops: [rm()], ...extra });

describe('constants', () => {
  it('has the limits the spec names', () => {
    expect(MAX_OPS).toBe(50);
    expect(NOTE_MAX).toBe(120);
    expect(MAX_BOARD_BYTES).toBe(200_000);
    expect(ACK_DELETE_MS).toBe(60_000);
    expect(REJECT_KEEP_MS).toBe(7 * 86_400_000);
  });
});

describe('changesPath', () => {
  it('is the changes collection under the board', () => {
    expect(changesPath('b1')).toBe('boards/b1/changes');
    expect(changesPath('wk9b3d1e03')).toBe('boards/wk9b3d1e03/changes');
  });
});

describe('changeState', () => {
  it('reads applied and rejected', () => {
    expect(changeState({ state: 'applied' })).toBe('applied');
    expect(changeState({ state: 'rejected' })).toBe('rejected');
  });

  it('counts an absent state, any other value and non-objects as pending', () => {
    const odd: unknown[] = [
      {},
      { state: 'pending' },
      { state: 'APPLIED' },
      { state: 'done' },
      { state: '' },
      { state: 1 },
      { state: null },
      { state: ['applied'] },
      null,
      undefined,
      'applied',
      5,
      [],
    ];
    for (const d of odd) expect(changeState(d)).toBe('pending');
  });

  it('ignores the rest of the document', () => {
    expect(changeState({ v: 2, at: 5, ops: 'junk', state: 'applied' })).toBe('applied');
  });
});

describe('orderChanges', () => {
  const c = (id: string, at: string, extra: Raw = {}) => ({ id, at, ...extra });

  it('sorts by at, then by id', () => {
    const out = orderChanges([
      c('b', '2026-01-02'),
      c('z', '2026-01-01'),
      c('a', '2026-01-02'),
      c('m', '2026-01-01'),
    ]);
    expect(out.map((x) => x.id)).toEqual(['m', 'z', 'a', 'b']);
  });

  it('compares plain strings, not by locale', () => {
    // Plain comparison puts 'B' (66) before 'a' (97); a locale compare would not.
    expect(orderChanges([c('x', 'a'), c('y', 'B')]).map((x) => x.id)).toEqual(['y', 'x']);
    expect(orderChanges([c('a', 'same'), c('B', 'same')]).map((x) => x.id)).toEqual(['B', 'a']);
  });

  it('returns a new array and leaves its input alone', () => {
    const input = deepFreeze([c('b', '2'), c('a', '1')]);
    const out = orderChanges(input);
    expect(out).not.toBe(input);
    expect(input.map((x) => x.id)).toEqual(['b', 'a']);
    expect(out.map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('returns the same items, with whatever else they carry', () => {
    const one = c('1', '2026-01-02', { raw: { k: 1 } });
    const two = c('2', '2026-01-01', { raw: { k: 2 } });
    const out = orderChanges([one, two]);
    expect(out[0]).toBe(two);
    expect(out[1]).toBe(one);
  });

  it('handles empty and single lists', () => {
    expect(orderChanges([])).toEqual([]);
    expect(orderChanges([c('a', '1')])).toEqual([c('a', '1')]);
  });
});

describe('parseChange: the document', () => {
  it('accepts the smallest change', () => {
    const r = parseChange('chg-1', doc());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.change.id).toBe('chg-1');
    expect(r.change.at).toBe(AT);
    expect(r.change.note).toBe('');
    expect(r.change.ops).toHaveLength(1);
    expect(r.change.ops[0]).toMatchObject({ op: 'removeCard', id: 'c1' });
  });

  it('keeps the ops in order', () => {
    const r = parseChange('c', doc({ ops: [rm('a'), rm('b'), rm('c')] }));
    if (!r.ok) throw new Error('should parse');
    expect(r.change.ops.map((o) => (o as { id?: string }).id)).toEqual(['a', 'b', 'c']);
  });

  it('ignores by, state, appliedAt, error and unknown fields', () => {
    const r = parseChange(
      'c',
      doc({ by: 'claude', state: 'applied', appliedAt: 'x', error: { op: 1 }, extra: [1] }),
    );
    expect(r.ok).toBe(true);
  });

  it('does not change what it is given', () => {
    const data = deepFreeze(doc({ note: 'n' }));
    expect(parseChange('c', data).ok).toBe(true);
  });

  it('rejects a version other than 1 as unsupported', () => {
    for (const v of [2, 0, -1, 1.5, undefined, null]) {
      const r = parseChange('c', doc({ v }));
      expect(r).toEqual({ ok: false, error: { op: -1, reason: 'unsupported version' } });
    }
    const r = parseChange('c', { at: AT, ops: [rm()] });
    expect(r).toEqual({ ok: false, error: { op: -1, reason: 'unsupported version' } });
  });

  it('rejects a version that is not the number 1', () => {
    for (const v of ['1', true, [1]]) {
      const r = parseChange('c', doc({ v }));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.op).toBe(-1);
    }
  });

  it('rejects an at that is not a string', () => {
    for (const at of [undefined, null, 5, {}, ['2026']]) {
      const r = parseChange('c', doc({ at }));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.op).toBe(-1);
    }
  });

  it('rejects data that is not an object', () => {
    for (const d of [null, undefined, 'change', 5, true]) {
      const r = parseChange('c', d);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.op).toBe(-1);
    }
  });

  it('rejects ops that are not an array, empty, or over 50, naming the change itself', () => {
    const many = (n: number): Raw[] => Array.from({ length: n }, (_, i) => rm(`c${i}`));
    const cases: unknown[] = [undefined, null, {}, 'ops', 5, [], many(51), many(200)];
    for (const ops of cases) {
      const r = parseChange('c', doc({ ops }));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.op).toBe(-1);
    }
  });

  it('accepts exactly 50 ops', () => {
    const ops = Array.from({ length: 50 }, (_, i) => rm(`c${i}`));
    const r = parseChange('c', doc({ ops }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.change.ops).toHaveLength(50);
  });

  it('gives errors the shape { op, reason }', () => {
    const r = parseChange('c', doc({ v: 2 }));
    if (r.ok) throw new Error('should fail');
    expect(Object.keys(r.error).sort()).toEqual(['op', 'reason']);
    expect(typeof r.error.reason).toBe('string');
  });
});

describe('parseChange: note', () => {
  const note = (n: unknown): string => {
    const r = parseChange('c', doc({ note: n }));
    if (!r.ok) throw new Error('should parse');
    return r.change.note;
  };

  it('keeps a short note and the empty string', () => {
    expect(note("Tick 'Ship it' on #12")).toBe("Tick 'Ship it' on #12");
    expect(note('')).toBe('');
  });

  it('cuts to 120 UTF-16 units', () => {
    expect(note('x'.repeat(120))).toBe('x'.repeat(120));
    expect(note('x'.repeat(121))).toBe('x'.repeat(120));
    expect(note('y'.repeat(500))).toHaveLength(120);
    expect(note('😀'.repeat(100))).toHaveLength(120);
  });

  it('ignores a note that is not a string, without rejecting the change', () => {
    for (const n of [undefined, null, 5, true, {}, ['a']]) expect(note(n)).toBe('');
  });
});

describe('parseChange: the op limit', () => {
  const many = (n: number): Raw[] => Array.from({ length: n }, (_, i) => rm(`c${i}`));
  const tooMany = { ok: false, error: { op: -1, reason: 'bad field: ops' } };

  it('stays 50 when no limit is given', () => {
    expect(parseChange('c', doc({ ops: many(50) })).ok).toBe(true);
    expect(parseChange('c', doc({ ops: many(51) }))).toEqual(tooMany);
    expect(parseChange('c', doc({ ops: many(51) }), undefined)).toEqual(tooMany);
  });

  it('takes up to 500 ops when the limit is 500', () => {
    for (const n of [51, 500]) {
      const r = parseChange('c', deepFreeze(doc({ ops: many(n) })), 500);
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.change.ops).toHaveLength(n);
    }
    expect(parseChange('c', doc({ ops: many(501) }), 500)).toEqual(tooMany);
  });

  it('applies a smaller limit too', () => {
    expect(parseChange('c', doc({ ops: many(2) }), 2).ok).toBe(true);
    expect(parseChange('c', doc({ ops: many(3) }), 2)).toEqual(tooMany);
  });

  it('still rejects an empty list and checks every op under a higher limit', () => {
    expect(parseChange('c', doc({ ops: [] }), 500)).toEqual(tooMany);
    const ops = [...many(399), { op: 'nope' }];
    expect(parseChange('c', doc({ ops }), 500)).toEqual({
      ok: false,
      error: { op: 399, reason: 'bad op' },
    });
  });
});

// One valid op per kind, and ways to break each (docs/specs/changes.md section 2).
const VALID: Record<string, Raw> = {
  addCard: { op: 'addCard', card: { id: 'n1' } },
  patchCard: { op: 'patchCard', id: 'c1', set: { x: 1 } },
  setStatus: { op: 'setStatus', id: 'c1', status: 'done' },
  editText: { op: 'editText', card: 'c1', field: 'desc', old: 'a', new: 'b' },
  addTag: { op: 'addTag', card: 'c1', tag: { id: 't1' } },
  removeTag: { op: 'removeTag', card: 'c1', tag: 't1' },
  removeCard: { op: 'removeCard', id: 'c1' },
  addLink: { op: 'addLink', link: { id: 'l1', a: 'c1', b: 'c2' } },
  patchLink: { op: 'patchLink', id: 'l1', set: { dir: 'both' } },
  removeLink: { op: 'removeLink', id: 'l1' },
  addFrame: { op: 'addFrame', frame: { id: 'f1' } },
  patchFrame: { op: 'patchFrame', id: 'f1', set: { title: 'T' } },
  removeFrame: { op: 'removeFrame', id: 'f1' },
  frameCards: { op: 'frameCards', frame: 'f1', add: ['c1'] },
  addLane: { op: 'addLane', lane: { id: 'L1', title: 'Now', at: 1 } },
  patchLane: { op: 'patchLane', id: 'L1', set: { title: 'T' } },
  removeLane: { op: 'removeLane', id: 'L1' },
  renameBoard: { op: 'renameBoard', name: 'New' },
};

const VALID_VARIANTS: Raw[] = [
  { op: 'patchCard', id: 'c1', unset: ['w', 'h'] },
  { op: 'patchCard', id: 'c1', set: { x: 1 }, unset: ['w'] },
  { op: 'editText', card: 'c1', field: 'title', old: 'a', new: '' },
  { op: 'editText', card: 'c1', field: 'desc', old: 'a', new: 'b', all: true },
  { op: 'editText', card: 'c1', field: 'desc', old: 'a', new: 'b', all: false },
  { op: 'removeTag', card: 'c1', label: 'bug' },
  { op: 'patchLink', id: 'l1', unset: ['label'] },
  { op: 'patchFrame', id: 'f1', unset: ['status'] },
  { op: 'frameCards', frame: 'f1', remove: ['c1'] },
  { op: 'frameCards', frame: 'f1', add: ['c1'], remove: ['c2'] },
  { op: 'addLane', lane: { id: 'L1', title: 'Now', at: 1 }, dir: 'across' },
  { op: 'addLane', lane: { id: 'L1', title: 'Now', at: 1 }, dir: 'down' },
  { op: 'setStatus', id: 'c1', status: 'active' },
  { op: 'setStatus', id: 'c1', status: 'focus' },
  { op: 'setStatus', id: 'c1', status: 'dropped' },
];

const BROKEN: Record<string, Raw[]> = {
  addCard: [
    { op: 'addCard' },
    { op: 'addCard', card: null },
    { op: 'addCard', card: 'n1' },
    { op: 'addCard', card: {} },
    { op: 'addCard', card: { id: 5 } },
  ],
  patchCard: [
    { op: 'patchCard', set: { x: 1 } },
    { op: 'patchCard', id: 5, set: { x: 1 } },
    { op: 'patchCard', id: 'c1' },
    { op: 'patchCard', id: 'c1', set: 'x' },
    { op: 'patchCard', id: 'c1', set: null },
    { op: 'patchCard', id: 'c1', unset: 'w' },
    { op: 'patchCard', id: 'c1', unset: [5] },
  ],
  setStatus: [
    { op: 'setStatus', status: 'done' },
    { op: 'setStatus', id: 'c1' },
    { op: 'setStatus', id: 'c1', status: 'blocked' },
    { op: 'setStatus', id: 'c1', status: 'Done' },
    { op: 'setStatus', id: 'c1', status: 5 },
    { op: 'setStatus', id: 7, status: 'done' },
  ],
  editText: [
    { op: 'editText', field: 'desc', old: 'a', new: 'b' },
    { op: 'editText', card: 5, field: 'desc', old: 'a', new: 'b' },
    { op: 'editText', card: 'c1', old: 'a', new: 'b' },
    { op: 'editText', card: 'c1', field: 'num', old: 'a', new: 'b' },
    { op: 'editText', card: 'c1', field: 'Desc', old: 'a', new: 'b' },
    { op: 'editText', card: 'c1', field: 'desc', new: 'b' },
    { op: 'editText', card: 'c1', field: 'desc', old: '', new: 'b' },
    { op: 'editText', card: 'c1', field: 'desc', old: 5, new: 'b' },
    { op: 'editText', card: 'c1', field: 'desc', old: 'a' },
    { op: 'editText', card: 'c1', field: 'desc', old: 'a', new: 5 },
    { op: 'editText', card: 'c1', field: 'desc', old: 'a', new: null },
    { op: 'editText', card: 'c1', field: 'desc', old: 'a', new: 'b', all: 'yes' },
    { op: 'editText', card: 'c1', field: 'desc', old: 'a', new: 'b', all: 1 },
  ],
  addTag: [
    { op: 'addTag', tag: { id: 't1' } },
    { op: 'addTag', card: 5, tag: { id: 't1' } },
    { op: 'addTag', card: 'c1' },
    { op: 'addTag', card: 'c1', tag: null },
    { op: 'addTag', card: 'c1', tag: {} },
    { op: 'addTag', card: 'c1', tag: { id: 3 } },
    { op: 'addTag', card: 'c1', tag: 't1' },
  ],
  removeTag: [
    { op: 'removeTag', tag: 't1' },
    { op: 'removeTag', card: 5, tag: 't1' },
    { op: 'removeTag', card: 'c1' },
    { op: 'removeTag', card: 'c1', tag: 't1', label: 'bug' },
    { op: 'removeTag', card: 'c1', tag: 5 },
    { op: 'removeTag', card: 'c1', label: 5 },
  ],
  removeCard: [{ op: 'removeCard' }, { op: 'removeCard', id: 5 }, { op: 'removeCard', id: null }],
  addLink: [
    { op: 'addLink' },
    { op: 'addLink', link: 'l1' },
    { op: 'addLink', link: { a: 'c1', b: 'c2' } },
    { op: 'addLink', link: { id: 'l1', b: 'c2' } },
    { op: 'addLink', link: { id: 'l1', a: 'c1' } },
    { op: 'addLink', link: { id: 'l1', a: 5, b: 'c2' } },
    { op: 'addLink', link: { id: 'l1', a: 'c1', b: null } },
  ],
  patchLink: [
    { op: 'patchLink', set: { dir: 'both' } },
    { op: 'patchLink', id: 5, set: { dir: 'both' } },
    { op: 'patchLink', id: 'l1' },
    { op: 'patchLink', id: 'l1', set: 'both' },
    { op: 'patchLink', id: 'l1', unset: 'label' },
    { op: 'patchLink', id: 'l1', unset: [1] },
  ],
  removeLink: [{ op: 'removeLink' }, { op: 'removeLink', id: 5 }],
  addFrame: [
    { op: 'addFrame' },
    { op: 'addFrame', frame: 'f1' },
    { op: 'addFrame', frame: {} },
    { op: 'addFrame', frame: { id: 5 } },
  ],
  patchFrame: [
    { op: 'patchFrame', set: { title: 'T' } },
    { op: 'patchFrame', id: 5, set: { title: 'T' } },
    { op: 'patchFrame', id: 'f1' },
    { op: 'patchFrame', id: 'f1', set: 'T' },
    { op: 'patchFrame', id: 'f1', unset: 'status' },
  ],
  removeFrame: [{ op: 'removeFrame' }, { op: 'removeFrame', id: 5 }],
  frameCards: [
    { op: 'frameCards', add: ['c1'] },
    { op: 'frameCards', frame: 5, add: ['c1'] },
    { op: 'frameCards', frame: 'f1', add: 'c1' },
    { op: 'frameCards', frame: 'f1', add: [5] },
    { op: 'frameCards', frame: 'f1', remove: 'c1' },
    { op: 'frameCards', frame: 'f1', remove: [null] },
  ],
  addLane: [
    { op: 'addLane' },
    { op: 'addLane', lane: 'L1' },
    { op: 'addLane', lane: {} },
    { op: 'addLane', lane: { id: 5, title: 'x', at: 1 } },
    { op: 'addLane', lane: { id: 'L1', title: 'x', at: 1 }, dir: 'sideways' },
    { op: 'addLane', lane: { id: 'L1', title: 'x', at: 1 }, dir: 5 },
  ],
  patchLane: [
    { op: 'patchLane', set: { title: 'T' } },
    { op: 'patchLane', id: 5, set: { title: 'T' } },
    { op: 'patchLane', id: 'L1' },
    { op: 'patchLane', id: 'L1', set: 'T' },
  ],
  removeLane: [{ op: 'removeLane' }, { op: 'removeLane', id: 5 }],
  renameBoard: [
    { op: 'renameBoard' },
    { op: 'renameBoard', name: 5 },
    { op: 'renameBoard', name: null },
  ],
};

describe('parseChange: ops', () => {
  it('covers every op kind in the valid and the broken tables', () => {
    expect(Object.keys(BROKEN).sort()).toEqual(Object.keys(VALID).sort());
    expect(Object.keys(VALID)).toHaveLength(18);
  });

  it.each(Object.entries(VALID))('accepts a well-formed %s', (_name, op) => {
    const r = parseChange('c', doc({ ops: [op] }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.change.ops[0]).toMatchObject(op);
  });

  it.each(VALID_VARIANTS.map((op) => [JSON.stringify(op), op] as const))(
    'accepts the variant %s',
    (_label, op) => {
      const r = parseChange('c', doc({ ops: [op] }));
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.change.ops[0]).toMatchObject(op);
    },
  );

  const brokenCases = Object.entries(BROKEN).flatMap(([name, list]) =>
    list.map((op) => [name, JSON.stringify(op), op] as const),
  );

  it.each(brokenCases)('rejects a broken %s at its index: %s', (_name, _label, op) => {
    const r = parseChange('c', doc({ ops: [rm('a'), rm('b'), op, rm('d')] }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.op).toBe(2);
      expect(typeof r.error.reason).toBe('string');
      expect(r.error.reason).not.toBe('');
    }
  });

  it('rejects an unknown op at its index', () => {
    const r = parseChange('c', doc({ ops: [rm(), { op: 'frobnicate', id: 'c1' }] }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.op).toBe(1);
  });

  it('rejects an op that is missing, not a string, or in the wrong case', () => {
    for (const op of [
      { id: 'c1' },
      { op: 5, id: 'c1' },
      { op: 'RemoveCard', id: 'c1' },
      { op: '' },
    ]) {
      const r = parseChange('c', doc({ ops: [rm(), op] }));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.op).toBe(1);
    }
  });

  it('rejects an op that is not an object', () => {
    for (const op of [null, 5, 'removeCard', true, undefined]) {
      const r = parseChange('c', doc({ ops: [rm(), op] }));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.op).toBe(1);
    }
  });

  it('names the first bad op when several are bad', () => {
    const r = parseChange(
      'c',
      doc({ ops: [rm(), { op: 'removeCard' }, rm(), { op: 'nope' }, { op: 'removeLink' }] }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.op).toBe(1);
  });
});

describe('appliedBody and rejectedBody', () => {
  const data = (): Raw => ({ v: 1, at: AT, by: 'claude', note: 'n', ops: [rm()] });

  it('appliedBody marks the document applied, keeping the rest', () => {
    const d = deepFreeze(data());
    const out = appliedBody(d, '2026-12-11T17:41:00Z');
    expect(out).toEqual({ ...data(), state: 'applied', appliedAt: '2026-12-11T17:41:00Z' });
    expect(out).not.toBe(d);
    expect(d).toEqual(data());
  });

  it('appliedBody replaces an earlier state', () => {
    const out = appliedBody({ ...data(), state: 'rejected', rejectedAt: 'x' }, 'T');
    expect(out.state).toBe('applied');
    expect(out.appliedAt).toBe('T');
  });

  it('rejectedBody marks the document rejected with the error and the time', () => {
    const d = deepFreeze(data());
    const error = { op: 2, reason: 'text not found' };
    const out = rejectedBody(d, error, '2026-12-11T17:41:00Z');
    expect(out).toEqual({
      ...data(),
      state: 'rejected',
      error: { op: 2, reason: 'text not found' },
      rejectedAt: '2026-12-11T17:41:00Z',
    });
    expect(out).not.toBe(d);
    expect(d).toEqual(data());
  });

  it('rejectedBody carries the change-level error -1', () => {
    const out = rejectedBody(data(), { op: -1, reason: 'board too large' }, 'T');
    expect(out.error).toEqual({ op: -1, reason: 'board too large' });
  });

  it('the bodies read back as applied and rejected', () => {
    expect(changeState(appliedBody(data(), 'T'))).toBe('applied');
    expect(changeState(rejectedBody(data(), { op: 0, reason: 'x' }, 'T'))).toBe('rejected');
  });
});

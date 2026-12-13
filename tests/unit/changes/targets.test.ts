// targetsOf: the ids a change touches that the user could be holding
// (docs/specs/changes.md section 3).
import { describe, expect, it } from 'vitest';
import { parseChange, targetsOf } from '../../../src/changes/changes';
import { deepFreeze } from '../shared/common';
import { AT } from './fixtures';

interface Want {
  cards?: string[];
  links?: string[];
  frames?: string[];
  lanes?: string[];
}

function targets(ops: unknown[]): Required<Want> {
  const r = parseChange('c1', deepFreeze({ v: 1, at: AT, ops }));
  if (!r.ok) throw new Error(`fixture does not parse: ${JSON.stringify(r.error)}`);
  const t = targetsOf(r.change);
  return {
    cards: [...t.cards].sort(),
    links: [...t.links].sort(),
    frames: [...t.frames].sort(),
    lanes: [...t.lanes].sort(),
  };
}
const none: Required<Want> = { cards: [], links: [], frames: [], lanes: [] };
const want = (w: Want): Required<Want> => ({ ...none, ...w });

describe('targetsOf', () => {
  it.each([
    ['addCard', { op: 'addCard', card: { id: 'k' } }, { cards: ['k'] }],
    ['patchCard', { op: 'patchCard', id: 'k', set: { x: 1 } }, { cards: ['k'] }],
    ['setStatus', { op: 'setStatus', id: 'k', status: 'done' }, { cards: ['k'] }],
    [
      'editText',
      { op: 'editText', card: 'k', field: 'desc', old: 'a', new: 'b' },
      { cards: ['k'] },
    ],
    ['addTag', { op: 'addTag', card: 'k', tag: { id: 't' } }, { cards: ['k'] }],
    ['removeTag by id', { op: 'removeTag', card: 'k', tag: 't' }, { cards: ['k'] }],
    ['removeTag by label', { op: 'removeTag', card: 'k', label: 'x' }, { cards: ['k'] }],
    ['removeCard', { op: 'removeCard', id: 'k' }, { cards: ['k'] }],
    ['patchLink', { op: 'patchLink', id: 'k', set: { dir: 'both' } }, { links: ['k'] }],
    ['removeLink', { op: 'removeLink', id: 'k' }, { links: ['k'] }],
    ['patchFrame', { op: 'patchFrame', id: 'k', set: { title: 'T' } }, { frames: ['k'] }],
    ['removeFrame', { op: 'removeFrame', id: 'k' }, { frames: ['k'] }],
    [
      'frameCards add',
      { op: 'frameCards', frame: 'k', add: ['a', 'b'] },
      { frames: ['k'], cards: ['a', 'b'] },
    ],
    [
      'frameCards remove',
      { op: 'frameCards', frame: 'k', remove: ['c'] },
      { frames: ['k'], cards: ['c'] },
    ],
    [
      'frameCards add and remove',
      { op: 'frameCards', frame: 'k', add: ['a'], remove: ['c'] },
      { frames: ['k'], cards: ['a', 'c'] },
    ],
    ['patchLane', { op: 'patchLane', id: 'k', set: { title: 'T' } }, { lanes: ['k'] }],
    ['removeLane', { op: 'removeLane', id: 'k' }, { lanes: ['k'] }],
  ] as [string, Record<string, unknown>, Want][])('%s', (_name, op, w) => {
    expect(targets([op])).toEqual(want(w));
  });

  it.each([
    ['addLink', { op: 'addLink', link: { id: 'k', a: 'c1', b: 'c2' } }],
    ['addFrame', { op: 'addFrame', frame: { id: 'k', cards: ['c1', 'c2'] } }],
    ['addLane', { op: 'addLane', lane: { id: 'k', title: 'T', at: 1 } }],
    ['renameBoard', { op: 'renameBoard', name: 'N' }],
  ])('%s touches nothing the user can be holding', (_name, op) => {
    expect(targets([op])).toEqual(none);
  });

  it('collects the targets of every op, once each', () => {
    const t = targets([
      { op: 'patchCard', id: 'c1', set: { x: 1 } },
      { op: 'editText', card: 'c1', field: 'title', old: 'a', new: 'b' },
      { op: 'setStatus', id: 'c2', status: 'focus' },
      { op: 'addLink', link: { id: 'l9', a: 'c1', b: 'c2' } },
      { op: 'removeLink', id: 'l1' },
      { op: 'patchLink', id: 'l1', unset: ['label'] },
      { op: 'frameCards', frame: 'f1', add: ['c3'] },
      { op: 'patchFrame', id: 'f1', set: { title: 'T' } },
      { op: 'removeLane', id: 'L1' },
      { op: 'removeCard', id: 'c3' },
    ]);
    expect(t).toEqual({
      cards: ['c1', 'c2', 'c3'],
      links: ['l1'],
      frames: ['f1'],
      lanes: ['L1'],
    });
  });

  it('returns sets', () => {
    const r = parseChange('c', { v: 1, at: AT, ops: [{ op: 'removeCard', id: 'a' }] });
    if (!r.ok) throw new Error('should parse');
    const t = targetsOf(r.change);
    for (const s of [t.cards, t.links, t.frames, t.lanes]) expect(s).toBeInstanceOf(Set);
  });
});

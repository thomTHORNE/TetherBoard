// clean() and lanes (docs/specs/lanes.md section 2): valid lanes are kept as
// the last two keys, invalid entries are dropped, and a board without lanes
// cleans exactly as before.
import { describe, expect, it } from 'vitest';
import { clean as cleanImpl } from '../../../src/schema/clean';
import { bodyOf } from '../../../src/schema/body';

type Out = Record<string, unknown> & { lanes?: Record<string, unknown>[]; laneDir?: unknown };
const clean = cleanImpl as unknown as (src: unknown) => Out;

const deepFreeze = <T>(v: T): T => {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(deepFreeze);
    Object.freeze(v);
  }
  return v;
};
const withLanes = (lanes: unknown, laneDir: unknown = 'across'): unknown => ({
  cards: [],
  links: [],
  laneDir,
  lanes,
});
const ids = (o: Out): unknown[] => (o.lanes ?? []).map((l) => l.id);

describe('clean() with lanes', () => {
  it('keeps valid lanes as the last two keys, in a fixed key order', () => {
    const out = clean(
      deepFreeze(
        withLanes(
          [
            { side: 1, at: 150.4, title: ' Discovery ', id: 'l1', extra: true },
            { id: 'l2', title: 'Build', at: 380 },
            { parent: 'l1', id: 's1', title: 'Pricing', side: -1, at: 700.6 },
          ],
          'down',
        ),
      ),
    );
    expect(Object.keys(out)).toEqual(['cards', 'seq', 'frames', 'links', 'laneDir', 'lanes']);
    expect(out.laneDir).toBe('down');
    expect(out.lanes).toEqual([
      { id: 'l1', title: 'Discovery', at: 150 },
      { id: 'l2', title: 'Build', at: 380 },
      { id: 's1', title: 'Pricing', at: 701, parent: 'l1', side: -1 },
    ]);
    expect(out.lanes!.map((l) => Object.keys(l))).toEqual([
      ['id', 'title', 'at'],
      ['id', 'title', 'at'],
      ['id', 'title', 'at', 'parent', 'side'],
    ]);
  });

  it('writes neither key when there are no valid lanes', () => {
    for (const lanes of [undefined, null, [], 'lanes', {}, [{ id: 'x', title: '', at: 1 }]]) {
      const out = clean(withLanes(lanes));
      expect(Object.keys(out)).toEqual(['cards', 'seq', 'frames', 'links']);
    }
  });

  it('a board without lanes saves the same body as before', () => {
    const doc = { cards: [{ id: 'a', x: 1, y: 2, title: 'T' }], links: [], frames: [] };
    expect(bodyOf('B', 1, doc)).toBe(JSON.stringify({ name: 'B', createdAt: 1, ...clean(doc) }));
    expect(bodyOf('B', 1, doc)).not.toContain('lane');
  });

  it('drops entries without a string id, a title or a finite position', () => {
    const out = clean(
      withLanes([
        { title: 'No id', at: 1 },
        { id: 5, title: 'Number id', at: 1 },
        { id: 'a', title: '   ', at: 1 },
        { id: 'b', title: 'No at' },
        { id: 'c', title: 'Text at', at: '10' },
        { id: 'd', title: 'NaN', at: NaN },
        { id: 'e', title: 'Inf', at: Infinity },
        { id: 'f', title: 7, at: 1 },
        { id: 'ok', title: 'Kept', at: -20 },
        null,
        'lane',
      ]),
    );
    expect(out.lanes).toEqual([{ id: 'ok', title: 'Kept', at: -20 }]);
  });

  it('keeps the first of two lanes with the same id', () => {
    const out = clean(
      withLanes([
        { id: 'a', title: 'First', at: 1 },
        { id: 'a', title: 'Second', at: 2 },
      ]),
    );
    expect(out.lanes).toEqual([{ id: 'a', title: 'First', at: 1 }]);
  });

  it('cuts a title to 80 characters', () => {
    const out = clean(withLanes([{ id: 'a', title: 'x'.repeat(100), at: 0 }]));
    expect(out.lanes![0].title).toBe('x'.repeat(80));
  });

  it('drops a sub-lane without a valid side, and its sub-lanes', () => {
    const out = clean(
      withLanes([
        { id: 'top', title: 'Top', at: 0 },
        { id: 's1', title: 'No side', at: 5, parent: 'top' },
        { id: 's2', title: 'Bad side', at: 5, parent: 'top', side: 2 },
        { id: 's3', title: 'Child of dropped', at: 1, parent: 's1', side: 1 },
        { id: 's4', title: 'Fine', at: 5, parent: 'top', side: 1 },
      ]),
    );
    expect(ids(out)).toEqual(['top', 's4']);
  });

  it('drops sub-lanes whose parent is missing or that form a loop', () => {
    const out = clean(
      withLanes([
        { id: 'top', title: 'Top', at: 0 },
        { id: 'orphan', title: 'Orphan', at: 1, parent: 'gone', side: 1 },
        { id: 'x', title: 'X', at: 1, parent: 'y', side: 1 },
        { id: 'y', title: 'Y', at: 1, parent: 'x', side: -1 },
        { id: 'self', title: 'Self', at: 1, parent: 'self', side: 1 },
        { id: 'deep', title: 'Deep', at: 1, parent: 'kid', side: 1 },
        { id: 'kid', title: 'Kid', at: 3, parent: 'top', side: -1 },
      ]),
    );
    // A sub-lane may name a parent listed after it.
    expect(ids(out)).toEqual(['top', 'deep', 'kid']);
  });

  it('a side without a parent makes a top lane; a non-string parent is dropped', () => {
    const out = clean(
      withLanes([
        { id: 'a', title: 'A', at: 0, side: 1 },
        { id: 'b', title: 'B', at: 0, parent: 3, side: 1 },
      ]),
    );
    expect(out.lanes).toEqual([{ id: 'a', title: 'A', at: 0 }]);
  });

  it('a missing or unknown direction is across', () => {
    for (const dir of [undefined, 'Down', 'vertical', 1, null]) {
      expect(clean(withLanes([{ id: 'a', title: 'A', at: 0 }], dir)).laneDir).toBe('across');
    }
    expect(clean(withLanes([{ id: 'a', title: 'A', at: 0 }], 'down')).laneDir).toBe('down');
  });

  it('is stable: cleaning its own output changes nothing', () => {
    const once = clean(
      withLanes([
        { id: 'a', title: 'A', at: 1 },
        { id: 'b', title: 'B', at: 2, parent: 'a', side: 1 },
      ]),
    );
    expect(JSON.stringify(clean(once))).toBe(JSON.stringify(once));
  });
});

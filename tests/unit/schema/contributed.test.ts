// A card's `contributed` mark (docs/proposals/contributed-cards.md section 3):
// only `true` is kept, right after status, and a card without it cleans to
// the same text as before the key existed.
import { describe, expect, it } from 'vitest';
import { bodyOf } from '../../../src/schema/body';
import { clean } from '../../../src/schema/clean';

const doc = (extra: Record<string, unknown>) => ({
  cards: [{ id: 'a', x: 1, y: 2, title: 'T', desc: 'D', done: false, tags: [], num: 1, ...extra }],
});

describe('clean: contributed', () => {
  it('keeps true, after status and before tags', () => {
    const card = clean(doc({ contributed: true, status: 'focus' })).cards[0];
    expect(card?.contributed).toBe(true);
    expect(Object.keys(card ?? {})).toEqual([
      'id',
      'x',
      'y',
      'title',
      'desc',
      'done',
      'status',
      'contributed',
      'tags',
      'num',
    ]);
  });

  it('drops every other value, and the card then cleans to the same text as without the key', () => {
    const plain = JSON.stringify(clean(doc({})));
    expect(plain).not.toContain('contributed');
    for (const contributed of [false, 1, 'true', null, {}, [true], undefined])
      expect(JSON.stringify(clean(doc({ contributed })))).toBe(plain);
  });

  it('survives a save, and an import or export of the saved body, unchanged', () => {
    const json = bodyOf('Plan', 1, doc({ contributed: true }));
    expect(json).toContain('"contributed":true');
    expect(bodyOf('Plan', 1, JSON.parse(json))).toBe(json);
  });
});

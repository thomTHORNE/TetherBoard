// applyChange for the card ops (docs/specs/changes.md section 2): addCard,
// patchCard, setStatus, editText, addTag, removeTag, removeCard.
import { describe, expect, it } from 'vitest';
import { clean } from '../../../src/schema/clean';
import { META, bad, board, cardOf, frameOf, ok, run } from './fixtures';

describe('addCard', () => {
  it('appends the card with clean() defaults and the next number', () => {
    const before = board();
    const r = ok(before, [{ op: 'addCard', card: { id: 'n1', title: 'New' } }]);
    expect(r.noop).toBe(false);
    expect(r.board.cards.map((c) => c.id)).toEqual(['c1', 'c2', 'c3', 'n1']);
    expect(cardOf(r.board, 'n1')).toMatchObject({
      id: 'n1',
      x: 0,
      y: 0,
      title: 'New',
      desc: '',
      done: false,
      tags: [],
      num: 4,
    });
    expect(r.board.seq).toBe(4);
    expect(r.meta).toEqual(META);
    expect(r.board.cards.slice(0, 3)).toEqual(before.cards);
  });

  it('adds the card to an empty board as number 1', () => {
    const r = ok(clean({}), [{ op: 'addCard', card: { id: 'n1' } }]);
    expect(cardOf(r.board, 'n1').num).toBe(1);
    expect(r.board.seq).toBe(1);
  });

  it('coerces fields as clean() does', () => {
    const r = ok(board(), [
      { op: 'addCard', card: { id: 'n1', x: 10.6, y: '20', title: 5, w: 100, desc: null } },
    ]);
    expect(cardOf(r.board, 'n1')).toMatchObject({ x: 11, y: 20, title: '5', w: 200, desc: '' });
  });

  it('numbers a card without num as max(seq, highest num) + 1', () => {
    // seq 7 is above the highest num 3.
    const b = board({ seq: 7 });
    expect(b.seq).toBe(7);
    const r = ok(b, [{ op: 'addCard', card: { id: 'n1' } }]);
    expect(cardOf(r.board, 'n1').num).toBe(8);
    expect(r.board.seq).toBe(8);
  });

  it('keeps a free positive num and raises seq to it only when it is higher', () => {
    const b = board({ seq: 7 });
    const low = ok(b, [{ op: 'addCard', card: { id: 'n1', num: 5 } }]);
    expect(cardOf(low.board, 'n1').num).toBe(5);
    expect(low.board.seq).toBe(7);
    const high = ok(b, [{ op: 'addCard', card: { id: 'n1', num: 12 } }]);
    expect(cardOf(high.board, 'n1').num).toBe(12);
    expect(high.board.seq).toBe(12);
  });

  it('marks the card as contributed, whatever the op says', () => {
    for (const extra of [
      {},
      { contributed: false },
      { contributed: 'no' },
      { contributed: true },
    ]) {
      const r = ok(board(), [{ op: 'addCard', card: { id: 'n1', ...extra } }]);
      expect(cardOf(r.board, 'n1').contributed).toBe(true);
      // The user's own cards stay unmarked.
      expect(r.board.cards.filter((c) => 'contributed' in c).map((c) => c.id)).toEqual(['n1']);
    }
  });

  it('keeps the mark through every later op, and no op can set or unset it', () => {
    const b = ok(board(), [{ op: 'addCard', card: { id: 'n1', title: 'New' } }]).board;
    const r = ok(b, [
      { op: 'patchCard', id: 'n1', set: { title: 'Newer' } },
      { op: 'setStatus', id: 'n1', status: 'done' },
      { op: 'editText', card: 'c1', field: 'title', old: 'One', new: 'Uno' },
    ]);
    expect(cardOf(r.board, 'n1')).toMatchObject({ title: 'Newer', done: true, contributed: true });
    expect(cardOf(r.board, 'c1')).not.toHaveProperty('contributed');
    for (const patch of [
      { id: 'n1', set: { contributed: false } },
      { id: 'n1', unset: ['contributed'] },
      { id: 'c1', set: { contributed: true } },
    ])
      expect(bad(b, [{ op: 'patchCard', ...patch }]).reason).toBe('field not allowed: contributed');
  });

  it('keeps a num given as numeric text', () => {
    const r = ok(board({ seq: 7 }), [{ op: 'addCard', card: { id: 'n1', num: '5' } }]);
    expect(cardOf(r.board, 'n1').num).toBe(5);
  });

  it('renumbers a card whose num is taken, zero, negative or not a number', () => {
    const b = board({ seq: 7 });
    for (const num of [2, 3, 2.9, 0, -4, 0.5, 'x', null, NaN, {}]) {
      const r = ok(b, [{ op: 'addCard', card: { id: 'n1', num } }]);
      expect(cardOf(r.board, 'n1').num).toBe(8);
      expect(r.board.seq).toBe(8);
    }
  });

  it('numbers several cards of one change in order, each seeing the earlier ones', () => {
    const r = ok(board({ seq: 7 }), [
      { op: 'addCard', card: { id: 'n1' } },
      { op: 'addCard', card: { id: 'n2' } },
      { op: 'addCard', card: { id: 'n3', num: 20 } },
      { op: 'addCard', card: { id: 'n4', num: 20 } },
      { op: 'addCard', card: { id: 'n5' } },
    ]);
    const nums = ['n1', 'n2', 'n3', 'n4', 'n5'].map((id) => cardOf(r.board, id).num);
    expect(nums).toEqual([8, 9, 20, 21, 22]);
    expect(r.board.seq).toBe(22);
  });

  it('is a no-op when the id exists, even with other values', () => {
    const before = board();
    const r = ok(before, [{ op: 'addCard', card: { id: 'c1', title: 'Other', num: 99 } }]);
    expect(r.noop).toBe(true);
    expect(r.board).toEqual(before);
  });

  it('does not take a number for a card that already exists', () => {
    const r = ok(board(), [
      { op: 'addCard', card: { id: 'c1' } },
      { op: 'addCard', card: { id: 'n1' } },
    ]);
    expect(cardOf(r.board, 'n1').num).toBe(4);
  });

  it('copies the card, so its tags can be coerced without touching the change', () => {
    const r = ok(board(), [
      {
        op: 'addCard',
        card: { id: 'n1', tags: [{ id: 'x', prop: 'type', label: 'goal', color: 'nope' }] },
      },
    ]);
    expect(cardOf(r.board, 'n1').tags).toEqual([
      { id: 'x', prop: 'type', label: 'Goal', color: '#387dc9' },
    ]);
  });
});

describe('patchCard', () => {
  it('sets x y title desc w h', () => {
    const r = ok(board(), [
      {
        op: 'patchCard',
        id: 'c1',
        set: { x: 5, y: 6, title: 'T', desc: 'D', w: 300, h: 150 },
      },
    ]);
    expect(cardOf(r.board, 'c1')).toMatchObject({
      x: 5,
      y: 6,
      title: 'T',
      desc: 'D',
      w: 300,
      h: 150,
    });
    expect(r.noop).toBe(false);
  });

  it('changes only that card', () => {
    const before = board();
    const r = ok(before, [{ op: 'patchCard', id: 'c1', set: { x: 99 } }]);
    expect(r.board.cards.slice(1)).toEqual(before.cards.slice(1));
    expect(r.board.frames).toEqual(before.frames);
    expect(r.board.links).toEqual(before.links);
    expect(r.board.seq).toBe(before.seq);
  });

  it('unsets w and h', () => {
    const b = board({
      cards: [{ id: 'c1', x: 0, y: 0, title: '', desc: '', w: 300, h: 120, tags: [] }],
    });
    expect(cardOf(b, 'c1').w).toBe(300);
    const r = ok(b, [{ op: 'patchCard', id: 'c1', unset: ['w', 'h'] }]);
    expect('w' in cardOf(r.board, 'c1')).toBe(false);
    expect('h' in cardOf(r.board, 'c1')).toBe(false);
  });

  it('sets and unsets in one op', () => {
    const b = board({
      cards: [{ id: 'c1', x: 0, y: 0, title: '', desc: '', w: 300, tags: [] }],
    });
    const r = ok(b, [{ op: 'patchCard', id: 'c1', set: { title: 'New' }, unset: ['w'] }]);
    expect(cardOf(r.board, 'c1').title).toBe('New');
    expect('w' in cardOf(r.board, 'c1')).toBe(false);
  });

  it('coerces set values as clean() does', () => {
    const r = ok(board(), [
      { op: 'patchCard', id: 'c1', set: { x: 10.4, w: 100 } },
      { op: 'patchCard', id: 'c2', set: { w: 5000 } },
    ]);
    expect(cardOf(r.board, 'c1')).toMatchObject({ x: 10, w: 200 });
    expect(cardOf(r.board, 'c2').w).toBe(720);
  });

  it.each(['id', 'num', 'done', 'status', 'tags', 'image', 'marks', 'mseq', 'foo'])(
    'rejects setting %s',
    (key) => {
      expect(
        bad(board(), [
          { op: 'removeLink', id: 'l1' },
          { op: 'patchCard', id: 'c1', set: { [key]: 1 } },
        ]),
      ).toEqual({
        op: 1,
        reason: `field not allowed: ${key}`,
      });
    },
  );

  it.each(['x', 'y', 'title', 'desc', 'num', 'done', 'foo'])('rejects unsetting %s', (key) => {
    expect(bad(board(), [{ op: 'patchCard', id: 'c1', unset: [key] }])).toEqual({
      op: 0,
      reason: `field not allowed: ${key}`,
    });
  });

  it('rejects the change when any key is not allowed, applying nothing', () => {
    const before = board();
    const r = run(before, [{ op: 'patchCard', id: 'c1', set: { x: 1, done: true } }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toEqual({ op: 0, reason: 'field not allowed: done' });
  });

  it('rejects a missing card, naming the op', () => {
    const e = bad(board(), [
      { op: 'patchCard', id: 'c1', set: { x: 1 } },
      { op: 'patchCard', id: 'ghost', set: { x: 1 } },
    ]);
    expect(e.op).toBe(1);
  });

  it('is a no-op when the values already hold', () => {
    const before = board();
    const r = ok(before, [
      { op: 'patchCard', id: 'c1', set: { x: 10, y: 20, title: 'One', desc: 'alpha beta' } },
      { op: 'patchCard', id: 'c2', unset: ['w', 'h'] },
    ]);
    expect(r.noop).toBe(true);
    expect(r.board).toEqual(before);
  });

  it('is a no-op when the value only differs before coercion', () => {
    const before = board();
    const r = ok(before, [{ op: 'patchCard', id: 'c1', set: { x: 10.4 } }]);
    expect(r.noop).toBe(true);
  });
});

describe('setStatus', () => {
  it.each([
    ['focus', { done: false, status: 'focus' }],
    ['dropped', { done: false, status: 'dropped' }],
    ['done', { done: true }],
    ['active', { done: false }],
  ] as const)('makes a card %s', (status, want) => {
    const r = ok(board(), [{ op: 'setStatus', id: 'c1', status }]);
    const c = cardOf(r.board, 'c1');
    expect(c).toMatchObject(want);
    if (!('status' in want)) expect('status' in c).toBe(false);
  });

  it('keeps done and status exclusive in both directions', () => {
    // c3 is done: focus clears done.
    const toFocus = ok(board(), [{ op: 'setStatus', id: 'c3', status: 'focus' }]);
    expect(cardOf(toFocus.board, 'c3')).toMatchObject({ done: false, status: 'focus' });
    // c1 focus then done: the status key goes.
    const b = board({
      cards: [{ id: 'c1', x: 0, y: 0, title: '', desc: '', status: 'focus', tags: [] }],
    });
    const toDone = ok(b, [{ op: 'setStatus', id: 'c1', status: 'done' }]);
    expect(cardOf(toDone.board, 'c1').done).toBe(true);
    expect('status' in cardOf(toDone.board, 'c1')).toBe(false);
  });

  it('makes an active card from a dropped one', () => {
    const b = board({
      cards: [{ id: 'c1', x: 0, y: 0, title: '', desc: '', status: 'dropped', tags: [] }],
    });
    const r = ok(b, [{ op: 'setStatus', id: 'c1', status: 'active' }]);
    expect(cardOf(r.board, 'c1').done).toBe(false);
    expect('status' in cardOf(r.board, 'c1')).toBe(false);
  });

  it('is a no-op when the card already has that status', () => {
    const before = board();
    expect(ok(before, [{ op: 'setStatus', id: 'c1', status: 'active' }]).noop).toBe(true);
    expect(ok(before, [{ op: 'setStatus', id: 'c3', status: 'done' }]).noop).toBe(true);
  });

  it('rejects a missing card', () => {
    expect(bad(board(), [{ op: 'setStatus', id: 'ghost', status: 'done' }]).op).toBe(0);
  });

  it('changes only that card', () => {
    const before = board();
    const r = ok(before, [{ op: 'setStatus', id: 'c1', status: 'focus' }]);
    expect(r.board.cards.slice(1)).toEqual(before.cards.slice(1));
  });
});

describe('editText', () => {
  const withDesc = (desc: string, title = 'T') =>
    board({ cards: [{ id: 'c1', x: 0, y: 0, title, desc, tags: [] }] });
  const edit = (extra: Record<string, unknown>) => ({
    op: 'editText',
    card: 'c1',
    field: 'desc',
    old: 'a',
    new: 'b',
    ...extra,
  });

  it('replaces the one occurrence in desc', () => {
    const r = ok(withDesc('- [ ] Ship it\n- [ ] Test it'), [
      edit({ old: '- [ ] Ship it', new: '- [x] Ship it' }),
    ]);
    expect(cardOf(r.board, 'c1').desc).toBe('- [x] Ship it\n- [ ] Test it');
    expect(r.noop).toBe(false);
  });

  it('edits the title field and leaves desc alone', () => {
    const r = ok(withDesc('abc', 'abc'), [edit({ field: 'title', old: 'b', new: 'X' })]);
    expect(cardOf(r.board, 'c1')).toMatchObject({ title: 'aXc', desc: 'abc' });
  });

  it('replaces every occurrence with all: true, and one with all: true too', () => {
    const many = ok(withDesc('a-a-a'), [edit({ all: true, new: 'z' })]);
    expect(cardOf(many.board, 'c1').desc).toBe('z-z-z');
    const one = ok(withDesc('a-b'), [edit({ all: true, new: 'z' })]);
    expect(cardOf(one.board, 'c1').desc).toBe('z-b');
  });

  it('does not rescan the text it inserted', () => {
    const r = ok(withDesc('aa'), [edit({ all: true, new: 'aaa' })]);
    expect(cardOf(r.board, 'c1').desc).toBe('aaaaaa');
  });

  it('can delete text with an empty new', () => {
    const r = ok(withDesc('keep drop keep'), [edit({ old: ' drop', new: '' })]);
    expect(cardOf(r.board, 'c1').desc).toBe('keep keep');
  });

  it('rejects an old that occurs more than once without all', () => {
    expect(bad(withDesc('a a'), [edit({})])).toEqual({ op: 0, reason: 'text occurs 2 times' });
    expect(bad(withDesc('a a a'), [edit({ all: false })])).toEqual({
      op: 0,
      reason: 'text occurs 3 times',
    });
  });

  it('rejects an old that is absent when new is absent too', () => {
    expect(bad(withDesc('xyz'), [edit({})])).toEqual({ op: 0, reason: 'text not found' });
    expect(bad(withDesc('xyz'), [edit({ all: true })])).toEqual({
      op: 0,
      reason: 'text not found',
    });
  });

  it('is a no-op when old is absent and the text already contains new', () => {
    const before = withDesc('- [x] Ship it');
    const r = ok(before, [edit({ old: '- [ ] Ship it', new: '- [x] Ship it' })]);
    expect(r.noop).toBe(true);
    expect(r.board).toEqual(before);
  });

  it('is a no-op when old is absent and new is empty', () => {
    const before = withDesc('xyz');
    const r = ok(before, [edit({ old: 'gone', new: '' })]);
    expect(r.noop).toBe(true);
    expect(r.board).toEqual(before);
  });

  it('checks the field that was named, not the other one', () => {
    // 'b' is in the title but not in desc: old is absent from desc.
    const b = withDesc('xyz', 'abc');
    expect(bad(b, [edit({ field: 'desc', old: 'b', new: 'q' })]).reason).toBe('text not found');
    const r = ok(b, [edit({ field: 'title', old: 'b', new: 'q' })]);
    expect(cardOf(r.board, 'c1')).toMatchObject({ title: 'aqc', desc: 'xyz' });
  });

  it('rejects a missing card', () => {
    expect(bad(withDesc('a'), [edit({ card: 'ghost' })]).op).toBe(0);
  });

  it('matches old literally, not as a pattern', () => {
    const r = ok(withDesc('axb a.b'), [edit({ old: 'a.b', new: 'DOT' })]);
    expect(cardOf(r.board, 'c1').desc).toBe('axb DOT');
    const star = ok(withDesc('x* (y) [z] ^$'), [edit({ old: '(y) [z]', new: '()' })]);
    expect(cardOf(star.board, 'c1').desc).toBe('x* () ^$');
  });

  it('inserts new literally, with no replacement patterns', () => {
    const r = ok(withDesc('price: X'), [edit({ old: 'X', new: "$& $1 $$ $` $'" })]);
    expect(cardOf(r.board, 'c1').desc).toBe("price: $& $1 $$ $` $'");
    const all = ok(withDesc('X X'), [edit({ old: 'X', new: '$&$&', all: true })]);
    expect(cardOf(all.board, 'c1').desc).toBe('$&$& $&$&');
  });

  it('is case-sensitive', () => {
    expect(bad(withDesc('ABC'), [edit({ old: 'abc', new: 'x' })]).reason).toBe('text not found');
  });

  it('sees the text of earlier ops', () => {
    const r = ok(withDesc('start'), [
      { op: 'patchCard', id: 'c1', set: { desc: 'one two' } },
      edit({ old: 'two', new: '2' }),
    ]);
    expect(cardOf(r.board, 'c1').desc).toBe('one 2');
  });

  it('applies several edits to one field in order', () => {
    const r = ok(withDesc('a'), [edit({ old: 'a', new: 'b' }), edit({ old: 'b', new: 'c' })]);
    expect(cardOf(r.board, 'c1').desc).toBe('c');
  });
});

describe('addTag', () => {
  const tag = (extra: Record<string, unknown>) => ({
    id: 't-new',
    prop: 'custom',
    label: 'mine',
    color: '#50946e',
    ...extra,
  });
  const add = (card: string, t: Record<string, unknown>) => ({ op: 'addTag', card, tag: t });

  it('appends a custom tag', () => {
    const r = ok(board(), [add('c1', tag({}))]);
    expect(cardOf(r.board, 'c1').tags).toEqual([
      { id: 't-new', prop: 'custom', label: 'mine', color: '#50946e' },
    ]);
    expect(r.noop).toBe(false);
  });

  it('puts the new tag last and leaves the card`s other tags alone', () => {
    const r = ok(board(), [add('c2', tag({}))]);
    expect(cardOf(r.board, 'c2').tags.map((t) => t.id)).toEqual(['t-goal', 't-bug', 't-new']);
  });

  it('coerces the tag as clean() does', () => {
    const r = ok(board(), [add('c1', { id: 'x', label: 'mine', color: 'red' })]);
    expect(cardOf(r.board, 'c1').tags).toEqual([
      { id: 'x', prop: 'custom', label: 'mine', color: '#7d7a75' },
    ]);
  });

  it('replaces the existing type tag with a new type tag', () => {
    const r = ok(board(), [add('c2', tag({ id: 't-risk', prop: 'type', label: 'Risk' }))]);
    expect(cardOf(r.board, 'c2').tags).toEqual([
      { id: 't-bug', prop: 'custom', label: 'bug', color: '#cf5148' },
      { id: 't-risk', prop: 'type', label: 'Risk', color: '#d27b2d' },
    ]);
  });

  it('treats a label that names a type as a type tag when prop is not custom', () => {
    const r = ok(board(), [add('c2', { id: 't-ctx', label: ' context ' })]);
    const tags = cardOf(r.board, 'c2').tags;
    expect(tags.map((t) => t.id)).toEqual(['t-bug', 't-ctx']);
    expect(tags[1]).toMatchObject({ prop: 'type', label: 'Context' });
  });

  it('adds a type tag to a card without one', () => {
    const r = ok(board(), [add('c1', tag({ prop: 'type', label: 'Decision' }))]);
    expect(cardOf(r.board, 'c1').tags).toEqual([
      { id: 't-new', prop: 'type', label: 'Decision', color: '#9a6bb4' },
    ]);
  });

  it('keeps the type tag when the new tag is custom, even with a type name', () => {
    const r = ok(board(), [add('c2', tag({ id: 't-cg', prop: 'custom', label: 'Goal' }))]);
    expect(cardOf(r.board, 'c2').tags.map((t) => [t.id, t.prop])).toEqual([
      ['t-goal', 'type'],
      ['t-bug', 'custom'],
      ['t-cg', 'custom'],
    ]);
  });

  it('keeps the type tag when prop is type but the label names no type', () => {
    const r = ok(board(), [add('c2', tag({ id: 't-x', prop: 'type', label: 'not a type' }))]);
    expect(cardOf(r.board, 'c2').tags.map((t) => [t.id, t.prop])).toEqual([
      ['t-goal', 'type'],
      ['t-bug', 'custom'],
      ['t-x', 'custom'],
    ]);
  });

  it('lets a later type tag of the same change replace an earlier one', () => {
    const r = ok(board(), [
      add('c1', tag({ id: 'a', prop: 'type', label: 'Goal' })),
      add('c1', tag({ id: 'b', prop: 'type', label: 'Risk' })),
    ]);
    expect(cardOf(r.board, 'c1').tags.map((t) => t.id)).toEqual(['b']);
  });

  it('is a no-op when the tag id is already on the card, whatever else it says', () => {
    const before = board();
    const r = ok(before, [add('c2', tag({ id: 't-bug', label: 'other' }))]);
    expect(r.noop).toBe(true);
    expect(r.board).toEqual(before);
    const type = ok(before, [add('c2', tag({ id: 't-goal', prop: 'type', label: 'Risk' }))]);
    expect(type.noop).toBe(true);
    expect(cardOf(type.board, 'c2').tags[0]).toMatchObject({ label: 'Goal' });
  });

  it('rejects a missing card', () => {
    expect(bad(board(), [add('ghost', tag({}))]).op).toBe(0);
  });
});

describe('removeTag', () => {
  const rmTag = (extra: Record<string, unknown>) => ({ op: 'removeTag', card: 'c2', ...extra });

  it('removes by id', () => {
    const r = ok(board(), [rmTag({ tag: 't-bug' })]);
    expect(cardOf(r.board, 'c2').tags.map((t) => t.id)).toEqual(['t-goal']);
    expect(r.noop).toBe(false);
  });

  it('removes every tag with that id', () => {
    const b = board({
      cards: [
        {
          id: 'c2',
          x: 0,
          y: 0,
          title: '',
          desc: '',
          tags: [
            { id: 'd', prop: 'custom', label: 'a' },
            { id: 'd', prop: 'custom', label: 'b' },
            { id: 'e', prop: 'custom', label: 'c' },
          ],
        },
      ],
    });
    expect(cardOf(b, 'c2').tags).toHaveLength(3);
    const r = ok(b, [rmTag({ tag: 'd' })]);
    expect(cardOf(r.board, 'c2').tags.map((t) => t.id)).toEqual(['e']);
  });

  it('removes by label, trimmed and case-insensitive', () => {
    for (const label of ['bug', 'BUG', '  Bug ', '\tbUg\n']) {
      const r = ok(board(), [rmTag({ label })]);
      expect(cardOf(r.board, 'c2').tags.map((t) => t.id)).toEqual(['t-goal']);
    }
  });

  it('removes every tag whose label matches', () => {
    const b = board({
      cards: [
        {
          id: 'c2',
          x: 0,
          y: 0,
          title: '',
          desc: '',
          tags: [
            { id: 'a', prop: 'custom', label: 'Bug' },
            { id: 'b', prop: 'custom', label: 'bug' },
            { id: 'c', prop: 'custom', label: 'bugs' },
          ],
        },
      ],
    });
    const r = ok(b, [rmTag({ label: 'BUG' })]);
    expect(cardOf(r.board, 'c2').tags.map((t) => t.id)).toEqual(['c']);
  });

  it('removes a type tag by its label', () => {
    const r = ok(board(), [rmTag({ label: 'goal' })]);
    expect(cardOf(r.board, 'c2').tags.map((t) => t.id)).toEqual(['t-bug']);
  });

  it('does not touch other cards, even with the same tag id', () => {
    const b = board({
      cards: [
        { id: 'c1', x: 0, y: 0, title: '', desc: '', tags: [{ id: 'same', label: 'q' }] },
        { id: 'c2', x: 0, y: 0, title: '', desc: '', tags: [{ id: 'same', label: 'q' }] },
      ],
    });
    const r = ok(b, [rmTag({ tag: 'same' })]);
    expect(cardOf(r.board, 'c1').tags).toHaveLength(1);
    expect(cardOf(r.board, 'c2').tags).toHaveLength(0);
  });

  it('is a no-op when nothing matches', () => {
    const before = board();
    for (const extra of [{ tag: 'nope' }, { label: 'nope' }, { label: 'bu' }]) {
      const r = ok(before, [rmTag(extra)]);
      expect(r.noop).toBe(true);
      expect(r.board).toEqual(before);
    }
  });

  it('rejects a missing card', () => {
    expect(bad(board(), [rmTag({ card: 'ghost', tag: 't-bug' })]).op).toBe(0);
  });
});

describe('removeCard', () => {
  it('removes the card and, through clean(), its links and frame membership', () => {
    const r = ok(board(), [{ op: 'removeCard', id: 'c1' }]);
    expect(r.board.cards.map((c) => c.id)).toEqual(['c2', 'c3']);
    expect(r.board.links).toEqual([]);
    expect(frameOf(r.board, 'f1').cards).toEqual([]);
    expect(r.noop).toBe(false);
  });

  it('keeps the frame, the other cards and their numbers, and seq', () => {
    const before = board();
    const r = ok(before, [{ op: 'removeCard', id: 'c3' }]);
    expect(r.board.cards).toEqual(before.cards.slice(0, 2));
    expect(r.board.frames).toEqual(before.frames);
    expect(r.board.links).toEqual(before.links);
    expect(r.board.seq).toBe(3);
  });

  it('drops links that end at the card, whichever end', () => {
    const b = board({
      links: [
        { id: 'l1', a: 'c1', b: 'c2' },
        { id: 'l2', a: 'c2', b: 'c3' },
        { id: 'l3', a: 'c1', b: 'c3' },
      ],
    });
    const r = ok(b, [{ op: 'removeCard', id: 'c2' }]);
    expect(r.board.links.map((l) => l.id)).toEqual(['l3']);
  });

  it('is a no-op when the card is already gone', () => {
    const before = board();
    const r = ok(before, [{ op: 'removeCard', id: 'ghost' }]);
    expect(r.noop).toBe(true);
    expect(r.board).toEqual(before);
  });
});

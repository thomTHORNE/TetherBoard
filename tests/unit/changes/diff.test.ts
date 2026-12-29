// What the preview of a change file shows (docs/specs/change-files.md section 2,
// diff.ts). `after` comes from real ops where an op can make the difference.
import { describe, expect, it } from 'vitest';
import { diffBoards, diffCount } from '../../../src/changes/diff';
import type { BoardDiff, DiffLine, DiffRow } from '../../../src/changes/diff';
import { clean } from '../../../src/schema/clean';
import type { Board } from '../../../src/schema/types';
import { deepFreeze, genBoard, makeRng } from '../schema/helpers';
import { META, board, laneBoard, ok, patched, type Raw } from './fixtures';

const NAMES = { before: META.name, after: META.name };

/** The whole expected diff: what is not given is empty, and undo takes it back. */
const want = (part: Partial<BoardDiff> = {}): BoardDiff => ({
  added: [],
  changed: [],
  removed: [],
  kept: { comments: 0, name: false },
  undoable: true,
  ...part,
});
const NOTHING = want({ undoable: false });

/** The diff between two boards, both frozen. */
const between = (before: Board, after: Board, names = NAMES): BoardDiff =>
  diffBoards(deepFreeze(before), deepFreeze(after), deepFreeze({ ...names }));

/** The diff of what these ops do to `before`. */
function diff(before: Board, ops: readonly unknown[]): BoardDiff {
  const r = ok(before, ops);
  return between(before, r.board, { before: META.name, after: r.meta.name });
}

const card = (num: number, title: string, ...lines: DiffLine[]): DiffRow => ({ num, title, lines });
const added = (title: string, ...lines: DiffLine[]): DiffRow => ({ title, lines });
const row = (title: string, ...texts: string[]): DiffRow => ({
  title,
  lines: texts.map((text) => ({ text })),
});
const link = (...texts: string[]): DiffRow => row('Link', ...texts);
const t = (text: string): DiffLine => ({ text });

const FRAME = { x: 0, y: 0, w: 320, h: 180 };
/** The shared board with its frame called Security (holds c1) and a second one, Backlog (holds c3). */
function base(extra: Raw = {}): Board {
  return board({
    frames: [
      { ...FRAME, id: 'f1', title: 'Security', cards: ['c1'] },
      { ...FRAME, id: 'f2', title: 'Backlog', x: 600, cards: ['c3'] },
    ],
    ...extra,
  });
}

const comment = (id: string, text: string): Raw => ({ id, by: 'contributor', at: 1000, text });
/** base() with a resolved conversation of one comment on c1. */
function talked(text = 'first'): Board {
  return patched(base(), 'cards', 'c1', {
    comments: [comment('k1', text)],
    commentsResolved: true,
  });
}
const say = (cardId: string, id: string, text: string): Raw => ({
  op: 'addComment',
  card: cardId,
  comment: { id, text },
});
const set = (id: string, patch: Raw): Raw => ({ op: 'patchCard', id, set: patch });

describe('nothing to show', () => {
  it('is empty for a board against itself and against an equal copy', () => {
    for (const b of [base(), talked(), laneBoard(), clean({})]) {
      expect(between(b, b)).toEqual(NOTHING);
      expect(between(b, JSON.parse(JSON.stringify(b)) as Board)).toEqual(NOTHING);
    }
  });

  it('gives no row for a difference in seq alone', () => {
    const b = base();
    const r = ok(b, [
      { op: 'addCard', card: { id: 'n1' } },
      { op: 'removeCard', id: 'n1' },
    ]);
    expect(r.board.seq).not.toBe(b.seq);
    expect(between(b, r.board)).toEqual(NOTHING);
  });

  it('gives no row when only the order of a list differs', () => {
    const b = patched(laneBoard(), 'cards', 'c1', {
      comments: [comment('k1', 'a'), comment('k2', 'b')],
    });
    const two = clean({
      ...b,
      links: [...b.links, { id: 'l2', a: 'c2', b: 'c3', dir: 'none' }],
      frames: [
        { ...FRAME, id: 'f1', title: 'Security', cards: ['c1', 'c3'] },
        { ...FRAME, id: 'f2', title: 'Backlog', cards: [] },
      ],
    });
    const turned = clean({
      ...two,
      cards: [...two.cards]
        .reverse()
        .map((c) => ({ ...c, tags: [...c.tags].reverse(), comments: c.comments?.toReversed() })),
      links: [...two.links].reverse(),
      frames: [...two.frames].reverse().map((f) => ({ ...f, cards: [...f.cards].reverse() })),
      lanes: [...(two.lanes ?? [])].reverse(),
    });
    expect(between(two, turned)).toEqual(NOTHING);
  });
});

describe('cards added', () => {
  it('is a row with the title and no number', () => {
    const d = diff(base(), [{ op: 'addCard', card: { id: 'n1', title: 'Fresh', desc: 'text' } }]);
    expect(d).toEqual(
      want({
        added: [added('Fresh', t('New card'), { label: 'Description', old: '', new: 'text' })],
      }),
    );
    expect(d.added[0].num).toBeUndefined();
  });

  it('gives the whole description, before the comments, and no line for a blank one', () => {
    const desc = '# Limits\n\n- 5 a minute\n- 50 a day';
    const d = diff(base(), [
      { op: 'addCard', card: { id: 'n1', title: 'Fresh', desc } },
      say('n1', 'k1', 'why'),
      { op: 'addCard', card: { id: 'n2', title: 'Blank', desc: ' \n ' } },
    ]);
    expect(d.added).toEqual([
      added(
        'Fresh',
        t('New card'),
        { label: 'Description', old: '', new: desc },
        t('Comment: “why”'),
      ),
      added('Blank', t('New card')),
    ]);
  });

  it('calls a blank title Untitled card and trims a title', () => {
    const d = diff(base(), [
      { op: 'addCard', card: { id: 'n1', title: '  ' } },
      { op: 'addCard', card: { id: 'n2', title: '  Spaced  ' } },
    ]);
    expect(d).toEqual(
      want({ added: [added('Untitled card', t('New card')), added('Spaced', t('New card'))] }),
    );
  });

  it('names the existing frame it went into, with no row for the frame', () => {
    const d = diff(base(), [
      { op: 'addCard', card: { id: 'n1', title: 'Fresh' } },
      { op: 'frameCards', frame: 'f1', add: ['n1'] },
    ]);
    expect(d).toEqual(want({ added: [added('Fresh', t('New card in the frame Security'))] }));
  });

  it('names a new frame it went into, after which the frame has its own row', () => {
    const d = diff(base(), [
      { op: 'addCard', card: { id: 'n1', title: 'Fresh' } },
      { op: 'addFrame', frame: { id: 'f3', title: ' Login ', cards: ['n1'] } },
    ]);
    expect(d).toEqual(
      want({
        added: [
          added('Fresh', t('New card in the frame Login')),
          row('Frame “Login”', 'New frame'),
        ],
      }),
    );
  });

  it('calls a blank frame Untitled frame', () => {
    const d = diff(base(), [
      { op: 'addCard', card: { id: 'n1', title: 'Fresh' } },
      { op: 'addFrame', frame: { id: 'f3', cards: ['n1'] } },
    ]);
    expect(d.added).toEqual([
      added('Fresh', t('New card in the frame Untitled frame')),
      row('Frame “Untitled frame”', 'New frame'),
    ]);
  });

  it('lists its comments, which undo takes back with the card', () => {
    const d = diff(base(), [
      { op: 'addCard', card: { id: 'n1', title: 'Fresh' } },
      say('n1', 'k1', 'why'),
      say('n1', 'k2', 'how'),
    ]);
    expect(d).toEqual(
      want({
        added: [added('Fresh', t('New card'), t('Comment: “why”'), t('Comment: “how”'))],
      }),
    );
  });
});

describe('cards changed', () => {
  it('shows a new title, and names the card by it', () => {
    const d = diff(base(), [
      { op: 'editText', card: 'c1', field: 'title', old: 'One', new: 'Uno' },
    ]);
    expect(d).toEqual(
      want({ changed: [card(1, 'Uno', { label: 'Title', old: 'One', new: 'Uno' })] }),
    );
  });

  it('calls a card whose title went blank Untitled card', () => {
    const d = diff(base(), [set('c1', { title: '' })]);
    expect(d.changed).toEqual([card(1, 'Untitled card', { label: 'Title', old: 'One', new: '' })]);
  });

  it('trims the title of the row', () => {
    const b = patched(base(), 'cards', 'c1', { title: '  One  ' });
    expect(diff(b, [set('c1', { x: 11 })]).changed).toEqual([card(1, 'One', t('Moved'))]);
  });

  it.each([
    ['one line in the middle', 'a\nb\nc\nd', 'a\nb\nX\nd', 'c', 'X'],
    ['the first line', 'a\nb\nc', 'X\nb\nc', 'a', 'X'],
    ['the last line', 'a\nb\nc', 'a\nb\nX', 'c', 'X'],
    ['several lines apart', 'a\nb\nc\nd\ne', 'a\nX\nc\nY\ne', 'b\nc\nd', 'X\nc\nY'],
    ['a line put in', 'a\nc', 'a\nb\nc', '', 'b'],
    ['a line taken out', 'a\nb\nc', 'a\nc', 'b', ''],
    ['a line appended', 'a', 'a\nb', '', 'b'],
    ['a repeated line appended', 'a\na', 'a\na\na', '', 'a'],
    ['every line', 'a\nb', 'x\ny\nz', 'a\nb', 'x\ny\nz'],
    ['text where there was none', '', 'new', '', 'new'],
    ['all text gone', 'old', '', 'old', ''],
  ])('keeps only the differing lines of a description: %s', (_name, from, to, old, now) => {
    const b = patched(base(), 'cards', 'c1', { desc: from });
    const d = diff(b, [set('c1', { desc: to })]);
    expect(d).toEqual(want({ changed: [card(1, 'One', { label: 'Description', old, new: now })] }));
  });

  it('trims the lines of a long description', () => {
    const lines = Array.from({ length: 300 }, (_, i) => `- [ ] step ${i}`);
    const b = patched(base(), 'cards', 'c1', { desc: lines.join('\n') });
    const d = diff(b, [
      { op: 'editText', card: 'c1', field: 'desc', old: '[ ] step 150\n', new: '[x] step 150\n' },
    ]);
    expect(d.changed).toEqual([
      card(1, 'One', { label: 'Description', old: '- [ ] step 150', new: '- [x] step 150' }),
    ]);
  });

  it.each([
    ['c1', 'focus', 'Status: Active → Focus'],
    ['c1', 'done', 'Status: Active → Done'],
    ['c1', 'dropped', 'Status: Active → Dropped'],
    ['c3', 'active', 'Status: Done → Active'],
    ['c3', 'dropped', 'Status: Done → Dropped'],
  ])('shows the status of %s set to %s', (id, status, text) => {
    const d = diff(base(), [{ op: 'setStatus', id, status }]);
    expect(d.changed).toHaveLength(1);
    expect(d.changed[0].lines).toEqual([t(text)]);
    expect(d.undoable).toBe(true);
  });

  it('lists tags added, then tags removed', () => {
    const d = diff(base(), [
      { op: 'removeTag', card: 'c2', label: 'bug' },
      { op: 'addTag', card: 'c2', tag: { id: 'u1', prop: 'custom', label: 'ui' } },
      { op: 'addTag', card: 'c2', tag: { id: 'u2', prop: 'custom', label: 'api' } },
    ]);
    expect(d).toEqual(
      want({
        changed: [card(2, 'Two', t('Tag added: ui'), t('Tag added: api'), t('Tag removed: bug'))],
      }),
    );
  });

  it('shows a replaced type tag as one added and one removed', () => {
    const d = diff(base(), [
      { op: 'addTag', card: 'c2', tag: { id: 'u1', prop: 'type', label: 'Risk' } },
    ]);
    expect(d.changed).toEqual([card(2, 'Two', t('Tag added: Risk'), t('Tag removed: Goal'))]);
  });

  it('counts a tag with the same id and another label as added and removed', () => {
    const b = base();
    const [goal, bug] = b.cards[1].tags;
    const after = patched(b, 'cards', 'c2', { tags: [goal, { ...bug, label: 'defect' }] });
    expect(between(b, after).changed).toEqual([
      card(2, 'Two', t('Tag added: defect'), t('Tag removed: bug')),
    ]);
  });

  it('says the frame a card went into, out of and between, without frame rows', () => {
    const into = diff(base(), [{ op: 'frameCards', frame: 'f1', add: ['c2'] }]);
    expect(into).toEqual(want({ changed: [card(2, 'Two', t('Frame: none → Security'))] }));
    const out = diff(base(), [{ op: 'frameCards', frame: 'f1', remove: ['c1'] }]);
    expect(out).toEqual(want({ changed: [card(1, 'One', t('Frame: Security → none'))] }));
    const across = diff(base(), [{ op: 'frameCards', frame: 'f2', add: ['c1'] }]);
    expect(across).toEqual(want({ changed: [card(1, 'One', t('Frame: Security → Backlog'))] }));
  });

  it('says an existing card went into a new frame', () => {
    const d = diff(base(), [
      { op: 'addFrame', frame: { id: 'f3', title: 'Login', cards: ['c2'] } },
    ]);
    expect(d).toEqual(
      want({
        added: [row('Frame “Login”', 'New frame')],
        changed: [card(2, 'Two', t('Frame: none → Login'))],
      }),
    );
  });

  it('counts the first frame that lists a card as its frame', () => {
    const b = base();
    // Not clean(): it would take the card out of the second frame.
    const after: Board = {
      ...b,
      frames: b.frames.map((f) => (f.id === 'f2' ? { ...f, cards: ['c3', 'c1'] } : f)),
    };
    expect(between(b, after)).toEqual(NOTHING);
  });

  it.each([
    ['x', { x: 11 }],
    ['y', { y: 21 }],
    ['both', { x: 11, y: 21 }],
  ])('says Moved once: %s', (_name, patch) => {
    expect(diff(base(), [set('c1', patch)])).toEqual(
      want({ changed: [card(1, 'One', t('Moved'))] }),
    );
  });

  it('says Resized when a size is set or unset', () => {
    const resized = want({ changed: [card(1, 'One', t('Resized'))] });
    expect(diff(base(), [set('c1', { w: 400 })])).toEqual(resized);
    expect(diff(base(), [set('c1', { h: 300 })])).toEqual(resized);
    const sized = patched(base(), 'cards', 'c1', { w: 400, h: 300 });
    expect(diff(sized, [{ op: 'patchCard', id: 'c1', unset: ['w', 'h'] }])).toEqual(resized);
  });

  it('shows a new comment, which undo does not take back', () => {
    const d = diff(base(), [say('c2', 'k1', 'Looks done')]);
    expect(d).toEqual(
      want({
        changed: [card(2, 'Two', t('New comment: “Looks done”'))],
        kept: { comments: 1, name: false },
        undoable: false,
      }),
    );
  });

  it('shows an edited comment by its differing lines', () => {
    const b = patched(base(), 'cards', 'c2', {
      comments: [comment('k1', 'keep\nold line\nend')],
    });
    const d = diff(b, [{ op: 'editComment', card: 'c2', id: 'k1', text: 'keep\nnew line\nend' }]);
    expect(d).toEqual(
      want({
        changed: [card(2, 'Two', { label: 'Comment', old: 'old line', new: 'new line' })],
        kept: { comments: 1, name: false },
        undoable: false,
      }),
    );
  });

  it('says a conversation was reopened', () => {
    const d = diff(talked(), [say('c1', 'k2', 'again')]);
    expect(d.changed).toEqual([
      card(1, 'One', t('New comment: “again”'), t('Conversation reopened')),
    ]);
    expect(d.kept).toEqual({ comments: 1, name: false });
    // Undo leaves the resolved mark alone, like the comment itself.
    expect(d.undoable).toBe(false);
  });

  it('puts all the lines of one card in order', () => {
    const d = diff(talked(), [
      say('c1', 'k2', 'two'),
      say('c1', 'k3', 'three'),
      { op: 'editComment', card: 'c1', id: 'k1', text: 'edited' },
      set('c1', { w: 400, x: 50 }),
      { op: 'frameCards', frame: 'f2', add: ['c1'] },
      { op: 'addTag', card: 'c1', tag: { id: 'u1', prop: 'custom', label: 'ui' } },
      { op: 'setStatus', id: 'c1', status: 'done' },
      set('c1', { desc: 'gamma', title: 'Uno' }),
    ]);
    expect(d).toEqual(
      want({
        changed: [
          card(
            1,
            'Uno',
            { label: 'Title', old: 'One', new: 'Uno' },
            { label: 'Description', old: 'alpha beta', new: 'gamma' },
            t('Status: Active → Done'),
            t('Tag added: ui'),
            t('Frame: Security → Backlog'),
            t('Moved'),
            t('Resized'),
            t('New comment: “two”'),
            t('New comment: “three”'),
            { label: 'Comment', old: 'first', new: 'edited' },
            t('Conversation reopened'),
          ),
        ],
        kept: { comments: 3, name: false },
      }),
    );
  });

  describe('a difference no line describes', () => {
    const picture = (): Board =>
      patched(base(), 'cards', 'c1', {
        image: { asset: 'asset-1', w: 800, h: 600 },
        marks: [{ id: 'p1', n: 1, x: 0.1, y: 0.2, note: 'pin' }],
      });
    const says = (text: string) => want({ changed: [card(1, 'One', t(text))] });

    it('says Changed for the resolved flag', () => {
      const open = patched(base(), 'cards', 'c1', { comments: [comment('k1', 'a')] });
      const closed = patched(open, 'cards', 'c1', { commentsResolved: true });
      expect(between(open, closed)).toEqual(says('Changed'));
    });

    it('names another picture and another pin', () => {
      const b = picture();
      const other = patched(b, 'cards', 'c1', { image: { asset: 'asset-2', w: 800, h: 600 } });
      expect(between(b, other)).toEqual(says('Picture changed'));
      const note = patched(b, 'cards', 'c1', { marks: [{ ...b.cards[0].marks?.[0], note: 'n' }] });
      expect(between(b, note)).toEqual(says('Image notes changed'));
    });

    it('names lost pins beside another line', () => {
      const b = picture();
      const after = patched(b, 'cards', 'c1', { x: 99, marks: [] });
      expect(between(b, after).changed).toEqual([
        card(1, 'One', t('Moved'), t('Image notes removed')),
      ]);
    });
  });
});

describe('cards removed', () => {
  const rm = (id: string): Raw => ({ op: 'removeCard', id });

  it('is a row with number and title, and no lines when nothing goes with it', () => {
    expect(diff(base(), [rm('c3')])).toEqual(want({ removed: [card(3, 'Three')] }));
  });

  it('says its link goes too, with no row for the link', () => {
    expect(diff(base(), [rm('c2')])).toEqual(
      want({ removed: [card(2, 'Two', t('Its link goes too'))] }),
    );
  });

  it('counts the links and comments that go with it', () => {
    const b = patched(
      base({
        links: [
          { id: 'l1', a: 'c1', b: 'c2', dir: 'forward' },
          { id: 'l2', a: 'c3', b: 'c1', dir: 'none' },
        ],
      }),
      'cards',
      'c1',
      { comments: [comment('k1', 'a'), comment('k2', 'b'), comment('k3', 'c')] },
    );
    expect(diff(b, [rm('c1')])).toEqual(
      want({
        removed: [card(1, 'One', t('Its 2 links go too'), t('Its 3 comments go too'))],
      }),
    );
  });

  it('says one comment in the singular', () => {
    expect(diff(talked(), [rm('c1')]).removed).toEqual([
      card(1, 'One', t('Its link goes too'), t('Its comment goes too')),
    ]);
  });

  it('gives a link removed along with its card no row of its own', () => {
    for (const ops of [
      [{ op: 'removeLink', id: 'l1' }, rm('c2')],
      [rm('c2'), { op: 'removeLink', id: 'l1' }],
    ]) {
      expect(diff(base(), ops)).toEqual(
        want({ removed: [card(2, 'Two', t('Its link goes too'))] }),
      );
    }
  });

  it('counts the link on both cards when both go, in board order', () => {
    expect(diff(base(), [rm('c2'), rm('c1')])).toEqual(
      want({
        removed: [card(1, 'One', t('Its link goes too')), card(2, 'Two', t('Its link goes too'))],
      }),
    );
  });

  it('calls a blank title Untitled card', () => {
    const b = patched(base(), 'cards', 'c3', { title: ' ' });
    expect(diff(b, [rm('c3')]).removed).toEqual([card(3, 'Untitled card')]);
  });
});

describe('links', () => {
  const patch = (extra: Raw, unset?: string[]): Raw => ({
    op: 'patchLink',
    id: 'l1',
    set: extra,
    ...(unset ? { unset } : {}),
  });

  it.each([
    ['forward', '#2 Two → #3 Three'],
    ['both', '#2 Two ↔ #3 Three'],
    ['none', '#2 Two – #3 Three'],
  ])('adds a %s link', (dir, text) => {
    const d = diff(base(), [{ op: 'addLink', link: { id: 'l2', a: 'c2', b: 'c3', dir } }]);
    expect(d).toEqual(want({ added: [link(text)] }));
  });

  it('adds the label after the ends', () => {
    const d = diff(base(), [
      { op: 'addLink', link: { id: 'l2', a: 'c2', b: 'c3', label: 'needs' } },
    ]);
    expect(d.added).toEqual([link('#2 Two → #3 Three · “needs”')]);
  });

  it('names a new card by its title alone, and a blank one Untitled card', () => {
    const b = patched(base(), 'cards', 'c1', { title: '' });
    const d = diff(b, [
      { op: 'addCard', card: { id: 'n1', title: 'Fresh' } },
      { op: 'addCard', card: { id: 'n2' } },
      { op: 'addLink', link: { id: 'l2', a: 'c1', b: 'n1' } },
      { op: 'addLink', link: { id: 'l3', a: 'n2', b: 'c2' } },
    ]);
    expect(d.added).toEqual([
      added('Fresh', t('New card')),
      added('Untitled card', t('New card')),
      link('#1 Untitled card → Fresh'),
      link('Untitled card → #2 Two'),
    ]);
  });

  it('removes a link, naming the cards as they were', () => {
    const d = diff(base(), [set('c1', { title: 'Uno' }), { op: 'removeLink', id: 'l1' }]);
    expect(d.removed).toEqual([link('#1 One → #2 Two')]);
    expect(d.added).toEqual([]);
  });

  it('shows the label of a removed link', () => {
    const b = patched(base(), 'links', 'l1', { label: 'uses' });
    expect(diff(b, [{ op: 'removeLink', id: 'l1' }])).toEqual(
      want({ removed: [link('#1 One → #2 Two · “uses”')] }),
    );
  });

  it('shows a changed label, absent being none, and names the cards as they are now', () => {
    const labelled = patched(base(), 'links', 'l1', { label: 'uses' });
    expect(diff(base(), [patch({ label: 'uses' })])).toEqual(
      want({ changed: [link('#1 One → #2 Two · “uses”', 'Label: none → “uses”')] }),
    );
    expect(diff(labelled, [patch({ label: 'needs' })]).changed).toEqual([
      link('#1 One → #2 Two · “needs”', 'Label: “uses” → “needs”'),
    ]);
    expect(diff(labelled, [{ op: 'patchLink', id: 'l1', unset: ['label'] }]).changed).toEqual([
      link('#1 One → #2 Two', 'Label: “uses” → none'),
    ]);
    const renamed = diff(base(), [set('c1', { title: 'Uno' }), patch({ dir: 'both' })]);
    expect(renamed.changed[1]).toEqual(link('#1 Uno ↔ #2 Two', 'Direction changed'));
  });

  it('shows a changed direction', () => {
    expect(diff(base(), [patch({ dir: 'none' })])).toEqual(
      want({ changed: [link('#1 One – #2 Two', 'Direction changed')] }),
    );
  });

  const pinned = (): Board => {
    const marks = [{ id: 'p1', n: 1, x: 0.1, y: 0.2, note: '' }];
    const image = { asset: 'asset-1', w: 800, h: 600 };
    const one = patched(base(), 'cards', 'c1', { image, marks });
    return patched(one, 'cards', 'c2', { image, marks });
  };

  it.each([{ as: 'top' }, { bs: 'bottom' }, { am: 'p1' }, { bm: 'p1' }, { as: 'top', bm: 'p1' }])(
    'says Attachment changed once for %o',
    (extra) => {
      expect(diff(pinned(), [patch(extra)])).toEqual(
        want({ changed: [link('#1 One → #2 Two', 'Attachment changed')] }),
      );
    },
  );

  it('puts label, direction and attachment in order', () => {
    const d = diff(base(), [patch({ as: 'top', dir: 'both', label: 'uses' })]);
    expect(d.changed).toEqual([
      link(
        '#1 One ↔ #2 Two · “uses”',
        'Label: none → “uses”',
        'Direction changed',
        'Attachment changed',
      ),
    ]);
  });

  it('matches links by id: re-made the other way round is a change', () => {
    const d = diff(base(), [
      { op: 'removeLink', id: 'l1' },
      { op: 'addLink', link: { id: 'l1', a: 'c2', b: 'c1' } },
    ]);
    expect(d).toEqual(want({ changed: [link('#2 Two → #1 One')] }));
  });
});

describe('frames', () => {
  it('adds an empty frame', () => {
    const d = diff(base(), [{ op: 'addFrame', frame: { id: 'f3', title: 'Login' } }]);
    expect(d).toEqual(want({ added: [row('Frame “Login”', 'New frame')] }));
  });

  it('shows name, status, move and size in order, with no row for its cards', () => {
    const d = diff(base(), [
      {
        op: 'patchFrame',
        id: 'f1',
        set: { h: 400, x: 20, status: 'done', title: 'Safety' },
      },
    ]);
    expect(d).toEqual(
      want({
        changed: [
          row(
            'Frame “Safety”',
            'Name: Security → Safety',
            'Status: Active → Done',
            'Moved',
            'Resized',
          ),
        ],
      }),
    );
  });

  it.each([
    [{ y: 40 }, 'Moved'],
    [{ w: 500 }, 'Resized'],
    [{ status: 'focus' }, 'Status: Active → Focus'],
    [{ status: 'dropped' }, 'Status: Active → Dropped'],
  ])('shows %o as %s', (patch, text) => {
    const d = diff(base(), [{ op: 'patchFrame', id: 'f1', set: patch }]);
    expect(d).toEqual(want({ changed: [row('Frame “Security”', text)] }));
  });

  it('shows a status that went back to Active', () => {
    const b = patched(base(), 'frames', 'f1', { status: 'done' });
    const d = diff(b, [{ op: 'patchFrame', id: 'f1', unset: ['status'] }]);
    expect(d.changed).toEqual([row('Frame “Security”', 'Status: Done → Active')]);
  });

  it('says the cards of a removed frame stay, and gives them no line', () => {
    const d = diff(base(), [{ op: 'removeFrame', id: 'f1' }]);
    expect(d).toEqual(want({ removed: [row('Frame “Security”', 'Its cards stay')] }));
  });

  it('says nothing about cards for an empty frame, or one whose cards all go', () => {
    const empty = patched(base(), 'frames', 'f1', { cards: [] });
    expect(diff(empty, [{ op: 'removeFrame', id: 'f1' }]).removed).toEqual([
      row('Frame “Security”'),
    ]);
    const d = diff(base(), [
      { op: 'removeCard', id: 'c3' },
      { op: 'removeFrame', id: 'f2' },
    ]);
    expect(d).toEqual(want({ removed: [card(3, 'Three'), row('Frame “Backlog”')] }));
  });

  it('says where a card went from a removed frame', () => {
    const d = diff(base(), [
      { op: 'frameCards', frame: 'f2', add: ['c1'] },
      { op: 'removeFrame', id: 'f1' },
    ]);
    expect(d.changed).toEqual([card(1, 'One', t('Frame: Security → Backlog'))]);
  });

  it('trims a frame title and calls a blank one Untitled frame', () => {
    const b = patched(base(), 'frames', 'f1', { title: '  Security  ' });
    expect(diff(b, [{ op: 'removeFrame', id: 'f1' }]).removed[0].title).toBe('Frame “Security”');
    const blank = patched(base(), 'frames', 'f1', { title: '' });
    expect(diff(blank, [{ op: 'removeFrame', id: 'f1' }]).removed[0].title).toBe(
      'Frame “Untitled frame”',
    );
  });
});

describe('lanes', () => {
  it('adds a lane, with no lines', () => {
    const d = diff(laneBoard(), [{ op: 'addLane', lane: { id: 'L3', title: 'Later', at: 500 } }]);
    expect(d).toEqual(want({ added: [row('Lane “Later”')] }));
  });

  it('removes a lane and its sub-lanes, in board order', () => {
    const d = diff(laneBoard(), [{ op: 'removeLane', id: 'L1' }]);
    expect(d).toEqual(want({ removed: [row('Lane “Now”'), row('Lane “Sub”')] }));
  });

  it('shows a new name and a move', () => {
    const d = diff(laneBoard(), [{ op: 'patchLane', id: 'L2', set: { at: 350, title: 'Soon' } }]);
    expect(d).toEqual(want({ changed: [row('Lane “Soon”', 'Name: Next → Soon', 'Moved')] }));
    const moved = diff(laneBoard(), [{ op: 'patchLane', id: 'L2', set: { at: 350 } }]);
    expect(moved.changed).toEqual([row('Lane “Next”', 'Moved')]);
  });
});

describe('the board name', () => {
  const rename: Raw = { op: 'renameBoard', name: 'Work' };
  const name = row('Board name', 'Plan → Work');

  it('alone is kept by undo, so nothing is undoable', () => {
    expect(diff(base(), [rename])).toEqual(
      want({ changed: [name], kept: { comments: 0, name: true }, undoable: false }),
    );
  });

  it('comes from the names given', () => {
    const b = base();
    expect(between(b, b, { before: 'Visual', after: 'Visual 2' }).changed).toEqual([
      row('Board name', 'Visual → Visual 2'),
    ]);
  });

  it('with a comment is still nothing to undo', () => {
    const d = diff(base(), [say('c1', 'k1', 'hi'), rename]);
    expect(d).toEqual(
      want({
        changed: [name, card(1, 'One', t('New comment: “hi”'))],
        kept: { comments: 1, name: true },
        undoable: false,
      }),
    );
  });

  it('comes first among the changed rows, then cards, links, frames and lanes', () => {
    const d = diff(laneBoard(), [
      { op: 'patchLane', id: 'L2', set: { at: 350 } },
      { op: 'patchFrame', id: 'f1', set: { x: 5 } },
      { op: 'patchLink', id: 'l1', set: { dir: 'both' } },
      set('c3', { x: 601 }),
      set('c1', { x: 11 }),
      rename,
    ]);
    expect(d.changed).toEqual([
      name,
      card(1, 'One', t('Moved')),
      card(3, 'Three', t('Moved')),
      link('#1 One ↔ #2 Two', 'Direction changed'),
      row('Frame “Frame”', 'Moved'),
      row('Lane “Next”', 'Moved'),
    ]);
  });

  it('orders added and removed rows the same way', () => {
    const d = diff(laneBoard(), [
      { op: 'addLane', lane: { id: 'L3', title: 'Later', at: 500 } },
      { op: 'addFrame', frame: { id: 'f9', title: 'Nine' } },
      { op: 'addLink', link: { id: 'l9', a: 'c2', b: 'c3' } },
      { op: 'addCard', card: { id: 'n1', title: 'First' } },
      { op: 'addCard', card: { id: 'n2', title: 'Second' } },
      { op: 'removeLane', id: 'L2' },
      { op: 'removeFrame', id: 'f1' },
      { op: 'removeLink', id: 'l1' },
      { op: 'removeCard', id: 'c3' },
    ]);
    expect(d.added).toEqual([
      added('First', t('New card')),
      added('Second', t('New card')),
      row('Frame “Nine”', 'New frame'),
      row('Lane “Later”'),
    ]);
    expect(d.removed).toEqual([
      card(3, 'Three'),
      link('#1 One → #2 Two'),
      row('Frame “Frame”', 'Its cards stay'),
      row('Lane “Next”'),
    ]);
  });
});

describe('kept, undoable and diffCount', () => {
  it('counts only comments added or edited on cards that were there before', () => {
    const b = patched(base(), 'cards', 'c2', { comments: [comment('k0', 'old')] });
    const d = diff(b, [
      say('c1', 'k1', 'a'),
      say('c1', 'k2', 'b'),
      { op: 'editComment', card: 'c2', id: 'k0', text: 'new' },
      { op: 'addCard', card: { id: 'n1' } },
      say('n1', 'k3', 'c'),
    ]);
    expect(d.kept).toEqual({ comments: 3, name: false });
    expect(d.undoable).toBe(true);
    expect(diffCount(d)).toBe(3);
  });

  it('is undoable when a card with a new comment also changed otherwise', () => {
    const d = diff(base(), [say('c1', 'k1', 'a'), set('c1', { x: 11 })]);
    expect(d).toEqual(
      want({
        changed: [card(1, 'One', t('Moved'), t('New comment: “a”'))],
        kept: { comments: 1, name: false },
      }),
    );
  });

  it('counts the rows of all three lists, not their lines', () => {
    const d = diff(base(), [
      { op: 'addCard', card: { id: 'n1' } },
      set('c1', { x: 11, title: 'Uno' }),
      { op: 'removeCard', id: 'c2' },
      { op: 'renameBoard', name: 'Work' },
    ]);
    expect([d.added.length, d.changed.length, d.removed.length]).toEqual([1, 2, 1]);
    expect(diffCount(d)).toBe(4);
    expect(diffCount(NOTHING)).toBe(0);
  });
});

describe('generated boards', () => {
  const SEED = 20261229;

  it(`differ from themselves in nothing (seed ${SEED})`, () => {
    for (let i = 0; i < 400; i++) {
      const b = clean(genBoard(makeRng(SEED + i * 7919)));
      // Duplicate ids are kept by clean(), and are no difference either.
      expect(between(b, b), `board ${i}`).toEqual(NOTHING);
      expect(between(b, structuredClone(b)), `board ${i}`).toEqual(NOTHING);
    }
  });
});

describe('a card removed and added again under its id', () => {
  const pictured = () =>
    patched(board(), 'cards', 'c1', {
      image: { asset: 'a1', w: 100, h: 80 },
      marks: [{ id: 'p1', n: 1, x: 0.5, y: 0.5, note: 'here' }],
      mseq: 1,
    });

  it('says that its picture, image notes and number went, beside its other changes', () => {
    const before = clean(pictured());
    const { board: after } = ok(before, [
      { op: 'removeCard', id: 'c1' },
      { op: 'addCard', card: { id: 'c1', x: 10, y: 20, title: 'One', desc: 'new' } },
    ]);
    const [row] = diffBoards(before, after, NAMES).changed;
    expect(row.lines).toEqual(
      expect.arrayContaining([
        { label: 'Description', old: 'alpha beta', new: 'new' },
        { text: 'Picture removed' },
        { text: 'Image notes removed' },
        { text: 'Number: #1 → #4' },
      ]),
    );
  });

  it('says nothing of a picture that stays', () => {
    const before = clean(pictured());
    const { board: after } = ok(before, [{ op: 'patchCard', id: 'c1', set: { title: 'Uno' } }]);
    expect(diffBoards(before, after, NAMES).changed[0].lines).toEqual([
      { label: 'Title', old: 'One', new: 'Uno' },
    ]);
  });
});

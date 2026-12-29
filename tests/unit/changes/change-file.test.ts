// Change files (docs/specs/change-files.md sections 1 and 2): telling one from
// an export, parsing it, the board's stamp, and the words and report for a
// rejection.
import { describe, expect, it } from 'vitest';
import {
  MAX_FILE_OPS,
  boardStamp,
  isChangeFile,
  opLabel,
  parseChangeFile,
  reasonText,
  rejectReport,
} from '../../../src/changes/change-file';
import { MAX_OPS, parseChange } from '../../../src/changes/changes';
import type { ChangeError } from '../../../src/changes/changes';
import { clean } from '../../../src/schema/clean';
import type { Board } from '../../../src/schema/types';
import { canon, deepFreeze, genBoard, isSecondPassStable, makeRng } from '../schema/helpers';
import { AT, bad, board, patched, type Raw } from './fixtures';

const NOW = Date.UTC(2026, 11, 29, 12, 34, 56, 789);
const rm = (id = 'c1'): Raw => ({ op: 'removeCard', id });
const file = (extra: Raw = {}): Raw => ({
  kind: 'changes',
  v: 1,
  board: 'b1',
  ops: [rm()],
  ...extra,
});
const parse = (v: unknown) => parseChangeFile(deepFreeze(v), NOW);
const parsed = (v: unknown) => {
  const r = parse(v);
  if (!r.ok) throw new Error(`rejected: ${JSON.stringify(r.error)}`);
  return r.file;
};
const manyOps = (n: number): Raw[] => Array.from({ length: n }, (_, i) => rm(`c${i}`));

describe('MAX_FILE_OPS', () => {
  it('is 500, and the inbox keeps 50', () => {
    expect(MAX_FILE_OPS).toBe(500);
    expect(MAX_OPS).toBe(50);
  });

  it('is what parseChange takes as its limit for a file', () => {
    const doc = { v: 1, at: AT, ops: manyOps(MAX_FILE_OPS) };
    expect(parseChange('c', doc, MAX_FILE_OPS).ok).toBe(true);
    expect(parseChange('c', doc).ok).toBe(false);
  });
});

describe('isChangeFile', () => {
  it('is any record whose kind is "changes", whatever else it holds', () => {
    const yes: unknown[] = [
      { kind: 'changes' },
      file(),
      { kind: 'changes', v: 99, ops: 'junk' },
      { kind: 'changes', app: 'other' },
      { kind: 'changes', app: 'tether-board', boards: [{ id: 'b1' }] },
    ];
    for (const v of yes) expect(isChangeFile(deepFreeze(v))).toBe(true);
  });

  it('is not an export file, another kind or a non-record', () => {
    const no: unknown[] = [
      { app: 'tether-board', boards: [] },
      { app: 'tether-board', v: 1, ops: [rm()], board: 'b1' },
      { kind: 'change' },
      { kind: 'Changes' },
      { kind: ' changes' },
      { kind: ['changes'] },
      { kind: 1 },
      {},
      [],
      [{ kind: 'changes' }],
      'changes',
      5,
      true,
      null,
      undefined,
    ];
    for (const v of no) expect(isChangeFile(v)).toBe(false);
  });
});

describe('parseChangeFile: a good file', () => {
  it('reads the smallest file, dated at the time of import', () => {
    expect(parse(file())).toEqual({
      ok: true,
      file: {
        board: 'b1',
        base: null,
        change: { id: '', at: new Date(NOW).toISOString(), note: '', ops: [rm()] },
      },
    });
  });

  it('reads a file with every field', () => {
    const ops = [{ op: 'setStatus', id: 'wk9b3d1e03', status: 'done' }];
    const v = {
      app: 'tether-board',
      kind: 'changes',
      v: 1,
      board: 'wk0000b001',
      base: 'k3j9x1',
      at: '2026-12-29T10:00:00Z',
      note: 'Close the login work',
      ops,
    };
    expect(parse(v)).toEqual({
      ok: true,
      file: {
        board: 'wk0000b001',
        base: 'k3j9x1',
        change: { id: '', at: '2026-12-29T10:00:00Z', note: 'Close the login work', ops },
      },
    });
  });

  it('keeps any string at as it is', () => {
    for (const at of ['', 'yesterday', '1999-01-01'])
      expect(parsed(file({ at })).change.at).toBe(at);
  });

  it('counts an at that is undefined as absent', () => {
    expect(parsed(file({ at: undefined })).change.at).toBe(new Date(NOW).toISOString());
  });

  it('treats a base that is not a non-empty string as absent', () => {
    for (const base of [undefined, null, '', 0, 5, true, {}, ['abc']])
      expect(parsed(file({ base })).base).toBeNull();
    expect(parsed(file({ base: 'abc' })).base).toBe('abc');
  });

  it('ignores app and unknown fields', () => {
    for (const app of [undefined, 'other', 5])
      expect(parsed(file({ app, state: 'applied', by: 'x', boards: [1] })).board).toBe('b1');
  });

  it('cuts the note to 120 and ignores one that is not a string', () => {
    expect(parsed(file({ note: 'x'.repeat(121) })).change.note).toBe('x'.repeat(120));
    for (const note of [5, null, {}, ['a']]) expect(parsed(file({ note })).change.note).toBe('');
  });

  it('takes more ops than the inbox does, up to 500', () => {
    for (const n of [1, 51, 500])
      expect(parsed(file({ ops: manyOps(n) })).change.ops).toHaveLength(n);
  });
});

describe('parseChangeFile: a file that is wrong', () => {
  const failed = (board: string | null, op: number, reason: string) => ({
    ok: false,
    board,
    error: { op, reason },
  });

  it('rejects a board that is not a non-empty string, with no id to name', () => {
    for (const id of [undefined, null, '', 5, true, {}, ['b1']])
      expect(parse(file({ board: id }))).toEqual(failed(null, -1, 'bad field: board'));
  });

  it('checks board first', () => {
    expect(parse(file({ board: '', v: 2, at: 5, ops: [] }))).toEqual(
      failed(null, -1, 'bad field: board'),
    );
  });

  it('then the version, then at, then ops, naming the board', () => {
    expect(parse(file({ v: 2, at: 5, ops: [] }))).toEqual(failed('b1', -1, 'unsupported version'));
    expect(parse(file({ at: 5, ops: [] }))).toEqual(failed('b1', -1, 'bad field: at'));
    expect(parse(file({ ops: [] }))).toEqual(failed('b1', -1, 'bad field: ops'));
  });

  it('rejects a version that is missing or not the number 1', () => {
    for (const v of [undefined, null, 0, 2, '1', true])
      expect(parse(file({ v }))).toEqual(failed('b1', -1, 'unsupported version'));
  });

  it('rejects an at that is there but is not a string', () => {
    for (const at of [null, 0, NOW, true, {}, [AT]])
      expect(parse(file({ at }))).toEqual(failed('b1', -1, 'bad field: at'));
  });

  it('rejects ops that are missing, not an array, empty or over 500', () => {
    for (const ops of [undefined, null, {}, 'ops', 5, [], manyOps(501)])
      expect(parse(file({ ops }))).toEqual(failed('b1', -1, 'bad field: ops'));
  });

  it('names the first bad op and its reason, as the inbox does', () => {
    expect(parse(file({ ops: [rm(), rm(), { op: 'nope' }, { op: 'removeCard' }] }))).toEqual(
      failed('b1', 2, 'bad op'),
    );
    expect(parse(file({ ops: [rm(), { op: 'setStatus', id: 'c1', status: 'x' }] }))).toEqual(
      failed('b1', 1, 'bad field: status'),
    );
    expect(
      parse(file({ ops: [...manyOps(60), { op: 'patchCard', id: 'c1', set: { num: 1 } }] })),
    ).toEqual(failed('b1', 60, 'field not allowed: num'));
  });

  it('rejects something that is not a record without throwing', () => {
    for (const v of [null, undefined, 'changes', 5]) {
      const r = parseChangeFile(v, NOW);
      expect(r).toMatchObject({ ok: false, board: null, error: { op: -1 } });
    }
  });
});

// A board with something in every place the stamp looks at.
function rich(): Board {
  return clean({
    seq: 9,
    cards: [
      {
        id: 'c1',
        x: 10,
        y: 20,
        title: 'One',
        desc: 'alpha',
        done: false,
        tags: [
          { id: 't1', prop: 'type', label: 'Goal', color: '#387dc9' },
          { id: 't2', prop: 'custom', label: 'bug', color: '#cf5148' },
        ],
        comments: [
          { id: 'k1', by: 'contributor', at: 1000, text: 'first' },
          { id: 'k2', by: 'author', at: 2000, text: 'second' },
        ],
        w: 300,
        h: 150,
        num: 1,
      },
      {
        id: 'c2',
        x: 400,
        y: 20,
        title: 'Two',
        desc: '',
        done: false,
        tags: [],
        num: 2,
        image: { asset: 'asset-1', w: 800, h: 600 },
        marks: [
          { id: 'p1', n: 1, x: 0.1, y: 0.2, note: 'pin' },
          { id: 'p2', n: 2, x: 0.5, y: 0.5, note: '', w: 0.2, h: 0.2 },
        ],
        mseq: 2,
      },
      { id: 'c3', x: 800, y: 20, title: 'Three', desc: '', done: true, tags: [], num: 3 },
    ],
    frames: [
      { id: 'f1', title: 'Security', x: 0, y: 0, w: 320, h: 180, cards: ['c1', 'c3'] },
      { id: 'f2', title: 'Backlog', x: 500, y: 0, w: 320, h: 180, cards: ['c2'] },
    ],
    links: [
      { id: 'l1', a: 'c1', b: 'c2', dir: 'forward', as: 'right', bs: 'left', label: 'uses' },
      { id: 'l2', a: 'c2', b: 'c3', dir: 'none', am: 'p1' },
    ],
    laneDir: 'across',
    lanes: [
      { id: 'L1', title: 'Now', at: 100 },
      { id: 'L2', title: 'Next', at: 300 },
      { id: 'S1', title: 'Sub', at: 50, parent: 'L1', side: 1 },
    ],
  });
}

/** The same value with every object's keys in the opposite order. */
function reversedKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(reversedKeys);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(
    Object.entries(v)
      .reverse()
      .map(([k, x]) => [k, reversedKeys(x)]),
  );
}

const STAMP = /^[a-z0-9]{1,64}$/;
const stampOf = (b: Board): string => boardStamp(deepFreeze(b));

describe('boardStamp: the string', () => {
  it('is short, in lower-case letters and digits, for any board', () => {
    const big = clean({
      cards: Array.from({ length: 500 }, (_, i) => ({
        id: `n${i}`,
        title: `Überschrift 😀 ${i}`,
        desc: 'x'.repeat(200),
      })),
    });
    for (const b of [clean({}), board(), rich(), big]) expect(stampOf(b)).toMatch(STAMP);
  });

  it('is the same every time', () => {
    expect(stampOf(rich())).toBe(stampOf(rich()));
  });

  it('does not depend on how the board was loaded', () => {
    const b = rich();
    const want = stampOf(b);
    expect(stampOf(clean(b))).toBe(want);
    expect(stampOf(clean(clean(b)))).toBe(want);
    expect(stampOf(JSON.parse(JSON.stringify(b)) as Board)).toBe(want);
    expect(stampOf(reversedKeys(b) as Board)).toBe(want);
  });

  it('does not change when clean() moves a num it had to give', () => {
    // A card without a number gets num as its last key; the next pass moves it.
    const once = clean({
      cards: [{ id: 'a', image: { asset: 'asset-1', w: 1, h: 1 } }, { id: 'b' }],
    });
    expect(stampOf(clean(once))).toBe(stampOf(once));
  });
});

const VARIANTS: readonly (readonly [string, (b: Board) => Board])[] = [
  [
    'card id',
    (b) => ({ ...b, cards: b.cards.map((c) => (c.id === 'c3' ? { ...c, id: 'z' } : c)) }),
  ],
  ['card number', (b) => patched(b, 'cards', 'c3', { num: 7 })],
  ['card title', (b) => patched(b, 'cards', 'c1', { title: 'one' })],
  ['card desc', (b) => patched(b, 'cards', 'c1', { desc: 'alphb' })],
  [
    'text moved from title to desc',
    (b) => patched(b, 'cards', 'c1', { title: 'On', desc: 'ealpha' }),
  ],
  ['card done', (b) => patched(b, 'cards', 'c1', { done: true })],
  ['card focus', (b) => patched(b, 'cards', 'c1', { status: 'focus' })],
  ['card dropped', (b) => patched(b, 'cards', 'c1', { status: 'dropped' })],
  ['card x', (b) => patched(b, 'cards', 'c1', { x: 11 })],
  ['card y', (b) => patched(b, 'cards', 'c1', { y: 21 })],
  ['card w', (b) => patched(b, 'cards', 'c1', { w: 301 })],
  ['card w removed', (b) => patched(b, 'cards', 'c1', { w: undefined })],
  ['card h', (b) => patched(b, 'cards', 'c1', { h: 151 })],
  ['tag removed', (b) => patched(b, 'cards', 'c1', { tags: b.cards[0].tags.slice(0, 1) })],
  [
    'tag label',
    (b) =>
      patched(b, 'cards', 'c1', {
        tags: [b.cards[0].tags[0], { ...b.cards[0].tags[1], label: 'bugs' }],
      }),
  ],
  [
    'tag id',
    (b) =>
      patched(b, 'cards', 'c1', {
        tags: [b.cards[0].tags[0], { ...b.cards[0].tags[1], id: 't9' }],
      }),
  ],
  [
    'tag colour',
    (b) =>
      patched(b, 'cards', 'c1', {
        tags: [b.cards[0].tags[0], { ...b.cards[0].tags[1], color: '#000000' }],
      }),
  ],
  ['tag order', (b) => patched(b, 'cards', 'c1', { tags: [...b.cards[0].tags].reverse() })],
  [
    'comment text',
    (b) =>
      patched(b, 'cards', 'c1', {
        comments: [{ ...b.cards[0].comments?.[0], text: 'firsT' }, b.cards[0].comments?.[1]],
      }),
  ],
  [
    'comment author',
    (b) =>
      patched(b, 'cards', 'c1', {
        comments: [{ ...b.cards[0].comments?.[0], by: 'author' }, b.cards[0].comments?.[1]],
      }),
  ],
  [
    'comment removed',
    (b) => patched(b, 'cards', 'c1', { comments: b.cards[0].comments?.slice(0, 1) }),
  ],
  [
    'comment order',
    (b) => patched(b, 'cards', 'c1', { comments: [...(b.cards[0].comments ?? [])].reverse() }),
  ],
  ['resolved flag', (b) => patched(b, 'cards', 'c1', { commentsResolved: true })],
  [
    'image asset',
    (b) => patched(b, 'cards', 'c2', { image: { asset: 'asset-2', w: 800, h: 600 } }),
  ],
  ['image size', (b) => patched(b, 'cards', 'c2', { image: { asset: 'asset-1', w: 801, h: 600 } })],
  [
    'pin note',
    (b) =>
      patched(b, 'cards', 'c2', {
        marks: [{ ...b.cards[1].marks?.[0], note: 'other' }, b.cards[1].marks?.[1]],
      }),
  ],
  [
    'pin place',
    (b) =>
      patched(b, 'cards', 'c2', {
        marks: [{ ...b.cards[1].marks?.[0], x: 0.11 }, b.cards[1].marks?.[1]],
      }),
  ],
  [
    'pin box',
    (b) =>
      patched(b, 'cards', 'c2', {
        marks: [b.cards[1].marks?.[0], { ...b.cards[1].marks?.[1], w: 0.3 }],
      }),
  ],
  [
    'pin order',
    (b) => patched(b, 'cards', 'c2', { marks: [...(b.cards[1].marks ?? [])].reverse() }),
  ],
  ['card order', (b) => ({ ...b, cards: [...b.cards].reverse() })],
  ['card removed', (b) => clean({ ...b, cards: b.cards.slice(0, 2) })],
  ['link id', (b) => patched(b, 'links', 'l1', { id: 'l9' })],
  ['link a', (b) => patched(b, 'links', 'l1', { a: 'c3' })],
  ['link b', (b) => patched(b, 'links', 'l1', { b: 'c3' })],
  ['link dir', (b) => patched(b, 'links', 'l1', { dir: 'both' })],
  ['link label', (b) => patched(b, 'links', 'l1', { label: 'used' })],
  ['link label removed', (b) => patched(b, 'links', 'l1', { label: undefined })],
  ['link am', (b) => patched(b, 'links', 'l2', { am: 'p2' })],
  ['link bm', (b) => patched(b, 'links', 'l1', { bm: 'p1' })],
  ['link order', (b) => ({ ...b, links: [...b.links].reverse() })],
  ['link removed', (b) => ({ ...b, links: b.links.slice(0, 1) })],
  ['frame id', (b) => patched(b, 'frames', 'f1', { id: 'f9' })],
  ['frame title', (b) => patched(b, 'frames', 'f1', { title: 'Safety' })],
  ['frame status', (b) => patched(b, 'frames', 'f1', { status: 'done' })],
  ['frame cards', (b) => patched(b, 'frames', 'f1', { cards: ['c1'] })],
  ['frame cards order', (b) => patched(b, 'frames', 'f1', { cards: ['c3', 'c1'] })],
  ['frame order', (b) => ({ ...b, frames: [...b.frames].reverse() })],
  ['frame removed', (b) => ({ ...b, frames: b.frames.slice(0, 1) })],
  ['lane id', (b) => patched(b, 'lanes', 'L2', { id: 'L9' })],
  ['lane title', (b) => patched(b, 'lanes', 'L1', { title: 'Then' })],
  ['lane at', (b) => patched(b, 'lanes', 'L1', { at: 101 })],
  ['lane parent', (b) => patched(b, 'lanes', 'S1', { parent: 'L2' })],
  ['lane side', (b) => patched(b, 'lanes', 'S1', { side: -1 })],
  ['lane order', (b) => ({ ...b, lanes: [...(b.lanes ?? [])].reverse() })],
  ['lane removed', (b) => clean({ ...b, lanes: b.lanes?.slice(0, 2) })],
  ['no lanes', (b) => clean({ ...b, lanes: [] })],
  ['lane direction', (b) => ({ ...b, laneDir: 'down' })],
];

describe('boardStamp: what it notices', () => {
  it.each(VARIANTS)('%s', (_name, change) => {
    const b = rich();
    const other = change(rich());
    // Guards the table: a variant that clean() undid would test nothing.
    expect(canon(other)).not.toBe(canon(b));
    expect(stampOf(other)).not.toBe(stampOf(b));
  });
});

describe('boardStamp: what it ignores', () => {
  const same = (other: Board): void => {
    expect(canon(other)).not.toBe(canon(rich()));
    expect(stampOf(other)).toBe(stampOf(rich()));
  };

  it('seq', () => {
    same({ ...rich(), seq: 99 });
  });

  it.each(['x', 'y', 'w', 'h'])('a frame box: %s', (key) => {
    same(patched(rich(), 'frames', 'f1', { [key]: 640 }));
  });

  it.each(['as', 'bs'])('a link side: %s', (key) => {
    same(patched(rich(), 'links', 'l1', { [key]: 'top' }));
    same(patched(rich(), 'links', 'l1', { [key]: undefined }));
  });

  it('the name, createdAt and lock of a stored body', () => {
    const stored = { name: 'Plan', createdAt: 1, ...rich(), lock: true as const };
    same(stored);
    expect(stampOf({ ...stored, name: 'Other' } as Board)).toBe(stampOf(rich()));
  });
});

describe('boardStamp: generated boards', () => {
  const SEED = 20261229;

  it(`survives clean() and a JSON round trip (seed ${SEED})`, () => {
    let tried = 0;
    for (let i = 0; i < 400; i++) {
      const r = makeRng(SEED + i * 7919);
      const input = genBoard(r);
      const b = clean(input);
      // clean() itself is not stable on these, so their content does differ.
      if (!isSecondPassStable(input, b)) continue;
      tried++;
      const want = stampOf(b);
      const where = `board ${i}`;
      expect(want, where).toMatch(STAMP);
      expect(boardStamp(clean(b)), where).toBe(want);
      expect(boardStamp(JSON.parse(JSON.stringify(b)) as Board), where).toBe(want);
    }
    expect(tried).toBeGreaterThan(200);
  });
});

describe('opLabel', () => {
  it.each([
    ['addCard', 'add card'],
    ['patchCard', 'change card'],
    ['setStatus', 'set status'],
    ['addTag', 'add tag'],
    ['removeTag', 'remove tag'],
    ['removeCard', 'remove card'],
    ['addComment', 'add comment'],
    ['editComment', 'edit comment'],
    ['addLink', 'add link'],
    ['patchLink', 'change link'],
    ['removeLink', 'remove link'],
    ['addFrame', 'add frame'],
    ['patchFrame', 'change frame'],
    ['removeFrame', 'remove frame'],
    ['frameCards', 'change the cards in a frame'],
    ['addLane', 'add lane'],
    ['patchLane', 'change lane'],
    ['removeLane', 'remove lane'],
    ['renameBoard', 'rename board'],
  ])('calls %s "%s"', (op, label) => {
    expect(opLabel(deepFreeze({ op }))).toBe(label);
  });

  it('calls editText by its field', () => {
    expect(opLabel({ op: 'editText', field: 'title' })).toBe('edit title');
    expect(opLabel({ op: 'editText', field: 'desc' })).toBe('edit description');
  });

  it('calls anything else an unknown operation', () => {
    const odd: unknown[] = [
      { op: 'nope' },
      { op: 'AddCard' },
      { op: 'toString' },
      { op: 'constructor' },
      { op: 5 },
      {},
      'addCard',
      5,
      null,
      undefined,
      [],
    ];
    for (const op of odd) expect(opLabel(op)).toBe('unknown operation');
  });
});

describe('reasonText', () => {
  const say = (reason: string, op: unknown = undefined): string =>
    reasonText(deepFreeze({ op: 0, reason }), deepFreeze(op));

  it.each([
    ['no such card', 'There is no such card on it.'],
    ['no such link', 'There is no such link on it.'],
    ['no such frame', 'There is no such frame on it.'],
    ['no such lane', 'There is no such lane on it.'],
    ['no such comment', 'There is no such comment on it.'],
    ['bad link ends', 'A link needs two different cards that are on it.'],
    ['not yours', 'An agent can’t edit your comments.'],
    ['lane not kept', 'The lane has no title or no valid place.'],
    ['comment too long', 'The comment is too long.'],
    ['board too large', 'It would be too large to save.'],
    ['bad value', 'It has a value the app can’t read.'],
    ['unsupported version', 'The file is in a version this app doesn’t know.'],
    ['bad op', 'The app doesn’t know this operation.'],
    ['bad field: at', '“at” is missing or not valid.'],
    ['bad field: board', '“board” is missing or not valid.'],
    ['field not allowed: num', '“num” can’t be changed this way.'],
    ['locked', 'locked'],
    ['not a change', 'not a change'],
    ['something new', 'something new'],
  ])('says %s in words', (reason, text) => {
    expect(say(reason)).toBe(text);
  });

  const edit = (old: string): Raw => ({ op: 'editText', card: 'c1', field: 'desc', old, new: 'n' });

  it('quotes the old text that was not found', () => {
    expect(say('text not found', edit('- [ ] Ship it'))).toBe(
      'The text to replace isn’t on the card: “- [ ] Ship it”',
    );
  });

  it('says how often a text occurs', () => {
    expect(say('text occurs 2 times', edit('a'))).toBe(
      'The text to replace is on the card 2 times: “a”',
    );
    expect(say('text occurs 13 times', edit('b c'))).toBe(
      'The text to replace is on the card 13 times: “b c”',
    );
  });

  it('cuts the old text to 120 characters, marking the cut', () => {
    const at = 'o'.repeat(120);
    const over = `${at}p`;
    expect(say('text not found', edit(at))).toBe(`The text to replace isn’t on the card: “${at}”`);
    expect(say('text not found', edit(over))).toBe(
      `The text to replace isn’t on the card: “${at}…”`,
    );
    expect(say('text occurs 3 times', edit(over))).toBe(
      `The text to replace is on the card 3 times: “${at}…”`,
    );
  });

  it('words the reasons the app really gives', () => {
    const op = { op: 'editText', card: 'c1', field: 'desc', old: 'a', new: 'z' };
    const error = bad(board(), [op]);
    expect(reasonText(error, op)).toBe('The text to replace is on the card 3 times: “a”');
    const gone = { op: 'setStatus', id: 'zz', status: 'done' };
    expect(reasonText(bad(board(), [gone]), gone)).toBe('There is no such card on it.');
  });
});

describe('rejectReport', () => {
  const HEAD = 'TetherBoard did not apply the change file. Nothing was changed.';
  const ONE = 'No operation of the file was applied. Fix this one and send the whole file again.';
  const FILE = 'Fix this and send the whole file again.';
  const AB = { id: 'b1', name: 'Architecture' };
  const edit = { op: 'editText', card: 'c1', field: 'desc', old: 'a', new: 'b' };
  const six: unknown[] = [rm('a'), rm('b'), rm('c'), edit, rm('e'), rm('f')];
  const report = (
    b: { id: string | null; name: string | null },
    error: ChangeError,
    ops: unknown,
  ): string => rejectReport(deepFreeze(b), deepFreeze(error), deepFreeze(ops));

  it('names the board, the op, the reason and the op itself', () => {
    expect(report(AB, { op: 3, reason: 'text not found' }, six)).toBe(
      [
        HEAD,
        'Board: Architecture (b1)',
        'Operation 4 of 6 (ops[3]): text not found',
        '{"op":"editText","card":"c1","field":"desc","old":"a","new":"b"}',
        ONE,
      ].join('\n'),
    );
  });

  it('gives the reason as the app has it, not in words', () => {
    const lines = report(AB, { op: 0, reason: 'bad field: status' }, six).split('\n');
    expect(lines[2]).toBe('Operation 1 of 6 (ops[0]): bad field: status');
  });

  it('gives only the id of a board with no name', () => {
    const lines = report({ id: 'b1', name: null }, { op: 0, reason: 'x' }, six).split('\n');
    expect(lines[1]).toBe('Board: b1');
    expect(lines).toHaveLength(5);
  });

  it('leaves the board line out when there is no id', () => {
    for (const name of [null, 'Architecture'])
      expect(report({ id: null, name }, { op: 0, reason: 'bad op' }, [5])).toBe(
        [HEAD, 'Operation 1 of 1 (ops[0]): bad op', '5', ONE].join('\n'),
      );
  });

  it('speaks of the file for op -1, with no op line', () => {
    for (const ops of [undefined, 'junk', [], six])
      expect(report(AB, { op: -1, reason: 'board too large' }, ops)).toBe(
        [HEAD, 'Board: Architecture (b1)', 'The file: board too large', FILE].join('\n'),
      );
    expect(report({ id: null, name: null }, { op: -1, reason: 'bad field: board' }, six)).toBe(
      [HEAD, 'The file: bad field: board', FILE].join('\n'),
    );
  });

  const long = (n: number): Raw => {
    const op = { op: 'renameBoard', name: '' };
    return { ...op, name: 'n'.repeat(n - JSON.stringify(op).length) };
  };
  const opLine = (op: unknown): string => report(AB, { op: 0, reason: 'x' }, [op]).split('\n')[3];

  it('keeps an op of 2,000 characters whole and cuts a longer one', () => {
    expect(opLine(long(2000))).toBe(JSON.stringify(long(2000)));
    expect(opLine(long(2000))).toHaveLength(2000);
    expect(opLine(long(2001))).toBe(JSON.stringify(long(2001)).slice(0, 2000));
    expect(opLine(long(9000))).toBe(JSON.stringify(long(9000)).slice(0, 2000));
  });

  it('keeps the op on one line', () => {
    const op = { op: 'renameBoard', name: 'two\nlines\r\n' };
    expect(report(AB, { op: 0, reason: 'x' }, [op]).split('\n')).toHaveLength(5);
    expect(opLine(op)).toBe(JSON.stringify(op));
  });
});

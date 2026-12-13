// applyChange as a whole (docs/specs/changes.md sections 1-3): order of ops,
// all or nothing, the size limit, noop, idempotency, and inputs left alone.
import { describe, expect, it } from 'vitest';
import { MAX_BOARD_BYTES, applyChange, parseChange } from '../../../src/changes/changes';
import type { Change } from '../../../src/changes/changes';
import { clean } from '../../../src/schema/clean';
import type { Board } from '../../../src/schema/types';
import { canon, deepFreeze, makeRng, type Rng } from '../schema/helpers';
import {
  AT,
  META,
  bad,
  board,
  bodyBytes,
  cardOf,
  frameOf,
  laneBoard,
  linkOf,
  ok,
  run,
  type Raw,
} from './fixtures';

describe('ops see the effect of the ones before them', () => {
  it('addCard then addLink to the new card', () => {
    const r = ok(board(), [
      { op: 'addCard', card: { id: 'n1', title: 'New' } },
      { op: 'addLink', link: { id: 'l2', a: 'c1', b: 'n1' } },
    ]);
    expect(linkOf(r.board, 'l2')).toMatchObject({ a: 'c1', b: 'n1', dir: 'forward' });
  });

  it('addCard then frameCards, addFrame, setStatus, addTag and editText on it', () => {
    const r = ok(board(), [
      { op: 'addCard', card: { id: 'n1', desc: 'to do' } },
      { op: 'frameCards', frame: 'f1', add: ['n1'] },
      { op: 'addFrame', frame: { id: 'f2', cards: ['n1'] } },
      { op: 'setStatus', id: 'n1', status: 'focus' },
      { op: 'addTag', card: 'n1', tag: { id: 't1', prop: 'custom', label: 'new' } },
      { op: 'editText', card: 'n1', field: 'desc', old: 'to do', new: 'done' },
    ]);
    expect(cardOf(r.board, 'n1')).toMatchObject({ desc: 'done', status: 'focus' });
    expect(cardOf(r.board, 'n1').tags.map((t) => t.id)).toEqual(['t1']);
    expect(frameOf(r.board, 'f2').cards).toEqual(['n1']);
    expect(frameOf(r.board, 'f1').cards).toEqual(['c1']);
  });

  it('addCard then removeCard leaves no card, but the number was taken', () => {
    const before = board();
    const r = ok(before, [
      { op: 'addCard', card: { id: 'n1' } },
      { op: 'removeCard', id: 'n1' },
    ]);
    expect(r.board.cards).toEqual(before.cards);
    expect(r.board.seq).toBe(before.seq + 1);
  });

  it('removeCard then an op on that card is rejected at the second op', () => {
    for (const second of [
      { op: 'patchCard', id: 'c1', set: { x: 1 } },
      { op: 'setStatus', id: 'c1', status: 'done' },
      { op: 'addTag', card: 'c1', tag: { id: 't' } },
      { op: 'editText', card: 'c1', field: 'desc', old: 'alpha', new: 'x' },
      { op: 'addLink', link: { id: 'l2', a: 'c1', b: 'c3' } },
    ]) {
      expect(bad(board(), [{ op: 'removeCard', id: 'c1' }, second]).op).toBe(1);
    }
  });

  it('removeCard then removeCard of the same card is a no-op the second time', () => {
    const r = ok(board(), [
      { op: 'removeCard', id: 'c1' },
      { op: 'removeCard', id: 'c1' },
    ]);
    expect(r.board.cards.map((c) => c.id)).toEqual(['c2', 'c3']);
  });

  it('removeTag then addTag of the same id puts the tag back, last', () => {
    const r = ok(board(), [
      { op: 'removeTag', card: 'c2', tag: 't-goal' },
      { op: 'addTag', card: 'c2', tag: { id: 't-goal', prop: 'type', label: 'Goal' } },
    ]);
    expect(cardOf(r.board, 'c2').tags.map((t) => t.id)).toEqual(['t-bug', 't-goal']);
  });

  it('removeLink then addLink with the same id replaces the link', () => {
    const r = ok(board(), [
      { op: 'removeLink', id: 'l1' },
      { op: 'addLink', link: { id: 'l1', a: 'c2', b: 'c3', dir: 'both' } },
    ]);
    expect(linkOf(r.board, 'l1')).toMatchObject({ a: 'c2', b: 'c3', dir: 'both' });
  });

  it('removeFrame then addFrame with the same id and the same cards', () => {
    const r = ok(board(), [
      { op: 'removeFrame', id: 'f1' },
      { op: 'addFrame', frame: { id: 'f1', title: 'Again', cards: ['c1', 'c2'] } },
    ]);
    expect(frameOf(r.board, 'f1')).toMatchObject({ title: 'Again', cards: ['c1', 'c2'] });
  });
});

describe('all or nothing', () => {
  it('rejects the whole change when a later op fails, with no board in the result', () => {
    const r = run(board(), [
      { op: 'patchCard', id: 'c1', set: { x: 99 } },
      { op: 'addCard', card: { id: 'n1' } },
      { op: 'patchCard', id: 'ghost', set: { x: 1 } },
    ]);
    expect(r).toEqual({ ok: false, error: { op: 2, reason: expect.any(String) } });
    expect(r.ok).toBe(false);
    expect('board' in r).toBe(false);
    expect('meta' in r).toBe(false);
  });

  it('names the first failing op when several fail', () => {
    const e = bad(board(), [
      { op: 'setStatus', id: 'c1', status: 'done' },
      { op: 'patchCard', id: 'ghost', set: { x: 1 } },
      { op: 'setStatus', id: 'ghost', status: 'done' },
    ]);
    expect(e.op).toBe(1);
  });

  it('rejects at the first op too', () => {
    expect(bad(board(), [{ op: 'setStatus', id: 'ghost', status: 'done' }]).op).toBe(0);
  });

  it('leaves its inputs as they were', () => {
    const b = board();
    const copy = JSON.stringify(b);
    run(b, [
      { op: 'patchCard', id: 'c1', set: { x: 99 } },
      { op: 'patchCard', id: 'ghost', set: { x: 1 } },
    ]);
    expect(JSON.stringify(b)).toBe(copy);
    expect(b).toEqual(board());
  });

  it('a rename before a failing op is not applied either', () => {
    const r = run(board(), [
      { op: 'renameBoard', name: 'New' },
      { op: 'removeLink', id: 'l1' },
      { op: 'patchLink', id: 'l1', set: { dir: 'both' } },
    ]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.op).toBe(2);
  });

  it('rejects a lane that is not kept, even after good ops', () => {
    const e = bad(board(), [
      { op: 'patchCard', id: 'c1', set: { x: 1 } },
      { op: 'addLane', lane: { id: 'L1', title: '', at: 1 } },
    ]);
    expect(e).toEqual({ op: 1, reason: 'lane not kept' });
  });
});

describe('the size limit', () => {
  const small = () =>
    board({ cards: [{ id: 'c1', x: 0, y: 0, title: 'One', desc: '', tags: [] }] });
  // A text of exactly n bytes in UTF-8, and in JSON (no escapes).
  const text = (n: number): string => 'é'.repeat(n >> 1) + 'x'.repeat(n & 1);
  const setDesc = (n: number) => ({ op: 'patchCard', id: 'c1', set: { desc: text(n) } });
  const room = (): number => MAX_BOARD_BYTES - bodyBytes(small());

  it('accepts a body of exactly 200,000 bytes', () => {
    const r = ok(small(), [setDesc(room())]);
    expect(bodyBytes(r.board)).toBe(MAX_BOARD_BYTES);
  });

  it('rejects a body of 200,001 bytes, naming the change itself', () => {
    expect(bad(small(), [setDesc(room() + 1)])).toEqual({ op: -1, reason: 'board too large' });
  });

  it('counts UTF-8 bytes, not characters', () => {
    // Fewer characters than the room, more bytes than the room.
    const chars = Math.floor(room() / 2) + 1;
    expect(chars).toBeLessThan(room());
    const e = bad(small(), [{ op: 'patchCard', id: 'c1', set: { desc: 'é'.repeat(chars) } }]);
    expect(e).toEqual({ op: -1, reason: 'board too large' });
  });

  it('measures the board after the last op, not along the way', () => {
    const r = ok(small(), [setDesc(room() + 5000), setDesc(10)]);
    expect(cardOf(r.board, 'c1').desc).toHaveLength(5);
  });

  it('measures the cleaned body, so a name counts too', () => {
    const e = bad(small(), [setDesc(room() - 5), { op: 'renameBoard', name: 'n'.repeat(80) }]);
    expect(e).toEqual({ op: -1, reason: 'board too large' });
  });

  it('rejects with -1 when ops add cards that no single op makes too big', () => {
    const ops = Array.from({ length: 5 }, (_, i) => ({
      op: 'addCard',
      card: { id: `n${i}`, desc: 'y'.repeat(45_000) },
    }));
    expect(bad(small(), ops)).toEqual({ op: -1, reason: 'board too large' });
  });
});

describe('noop', () => {
  it('is false for a change that changes the board', () => {
    expect(ok(board(), [{ op: 'patchCard', id: 'c1', set: { x: 11 } }]).noop).toBe(false);
  });

  it('is true when ops cancel out', () => {
    const before = board();
    const r = ok(before, [
      { op: 'patchCard', id: 'c1', set: { x: 500 } },
      { op: 'patchCard', id: 'c1', set: { x: 10 } },
    ]);
    expect(r.noop).toBe(true);
    expect(r.board).toEqual(before);
  });

  it('compares the cleaned result with the cleaned input', () => {
    // The input is not canonical: x 1.6 and a card with no num.
    const messy = {
      cards: [
        { id: 'a', x: 1.6, title: 'A' },
        { id: 'b', title: 'B', desc: 'text' },
      ],
    } as unknown as Board;
    const cleaned = clean(messy);
    const r = run(messy, [{ op: 'removeCard', id: 'ghost' }]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.noop).toBe(true);
    expect(r.board).toEqual(cleaned);
    expect(cardOf(r.board, 'a').x).toBe(2);
  });

  it('is false for a rename alone, and true for a rename to the same name', () => {
    expect(ok(board(), [{ op: 'renameBoard', name: 'Other' }]).noop).toBe(false);
    expect(ok(board(), [{ op: 'renameBoard', name: META.name }]).noop).toBe(true);
  });

  it('is false when a card is added and removed again (seq moved)', () => {
    const r = ok(board(), [
      { op: 'addCard', card: { id: 'n1' } },
      { op: 'removeCard', id: 'n1' },
    ]);
    expect(r.noop).toBe(false);
  });
});

describe('idempotency', () => {
  const MIXED: Raw[] = [
    { op: 'addCard', card: { id: 'n1', title: 'New', desc: '- [ ] Ship it' } },
    {
      op: 'editText',
      card: 'n1',
      field: 'desc',
      old: '- [ ] Ship it',
      new: '- [x] Ship it',
    },
    { op: 'patchCard', id: 'c1', set: { x: 50, title: 'Uno' }, unset: ['w'] },
    { op: 'setStatus', id: 'c3', status: 'focus' },
    { op: 'addTag', card: 'c1', tag: { id: 't-new', prop: 'type', label: 'Risk' } },
    { op: 'removeTag', card: 'c2', label: ' BUG ' },
    { op: 'addLink', link: { id: 'l2', a: 'n1', b: 'c3' } },
    { op: 'patchLink', id: 'l1', set: { label: 'why' }, unset: ['bs'] },
    { op: 'removeLink', id: 'ghost' },
    { op: 'addFrame', frame: { id: 'f2', title: 'New frame', cards: ['n1'] } },
    { op: 'frameCards', frame: 'f1', add: ['c3'], remove: ['zz'] },
    { op: 'patchFrame', id: 'f1', set: { status: 'focus' } },
    { op: 'removeFrame', id: 'ghost' },
    { op: 'addLane', lane: { id: 'L1', title: 'Now', at: 100 }, dir: 'down' },
    { op: 'removeLane', id: 'ghost' },
    { op: 'removeCard', id: 'ghost' },
    { op: 'renameBoard', name: 'Renamed' },
  ];

  it('applying a mixed change to its own result changes nothing', () => {
    const first = ok(board(), MIXED);
    expect(first.noop).toBe(false);
    const second = ok(first.board, MIXED, first.meta);
    expect(second.noop).toBe(true);
    expect(second.board).toEqual(first.board);
    expect(second.meta).toEqual(first.meta);
  });

  it('the mixed change did what it said', () => {
    const r = ok(board(), MIXED);
    expect(cardOf(r.board, 'n1')).toMatchObject({ desc: '- [x] Ship it', num: 4 });
    expect(cardOf(r.board, 'c1')).toMatchObject({ x: 50, title: 'Uno' });
    expect(cardOf(r.board, 'c3')).toMatchObject({ done: false, status: 'focus' });
    expect(cardOf(r.board, 'c2').tags.map((t) => t.id)).toEqual(['t-goal']);
    expect(frameOf(r.board, 'f1')).toMatchObject({ cards: ['c1', 'c3'], status: 'focus' });
    expect(frameOf(r.board, 'f2').cards).toEqual(['n1']);
    expect(r.board.laneDir).toBe('down');
    expect(r.meta.name).toBe('Renamed');
  });

  it('applying it a third time still changes nothing', () => {
    const first = ok(board(), MIXED);
    const second = ok(first.board, MIXED, first.meta);
    const third = ok(second.board, MIXED, second.meta);
    expect(third.noop).toBe(true);
    expect(third.board).toEqual(first.board);
  });

  it('a change applied on top of a board that moved on keeps the later edits', () => {
    // Another edit arrives between the two applications.
    const first = ok(board(), MIXED);
    const edited = ok(first.board, [{ op: 'patchCard', id: 'c2', set: { x: 777 } }], first.meta);
    const again = ok(edited.board, MIXED, edited.meta);
    expect(again.noop).toBe(true);
    expect(cardOf(again.board, 'c2').x).toBe(777);
  });
});

describe('inputs are not mutated', () => {
  it('leaves a frozen board, meta and change alone, and returns a new board', () => {
    const b = deepFreeze(laneBoard());
    const meta = deepFreeze({ ...META });
    const p = parseChange(
      'c1',
      deepFreeze({
        v: 1,
        at: AT,
        ops: [
          { op: 'addCard', card: { id: 'n1', tags: [{ id: 't', label: 'x' }] } },
          { op: 'addTag', card: 'c2', tag: { id: 't2', prop: 'type', label: 'Risk' } },
          { op: 'frameCards', frame: 'f1', add: ['c2', 'n1'] },
          { op: 'addFrame', frame: { id: 'f2', cards: ['c3'] } },
          { op: 'removeCard', id: 'c1' },
          { op: 'removeLane', id: 'L1' },
          { op: 'renameBoard', name: 'X' },
        ],
      }),
    );
    if (!p.ok) throw new Error('should parse');
    const change: Change = deepFreeze(p.change);
    const r = applyChange(b, meta, change);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.board).not.toBe(b);
    expect(r.meta).not.toBe(meta);
    expect(meta).toEqual(META);
  });

  it('returns a board that does not share its parts with the change', () => {
    const op = { op: 'addCard', card: { id: 'n1', tags: [{ id: 't', label: 'x' }] } };
    const r = ok(board(), [op]);
    expect(cardOf(r.board, 'n1').tags).not.toBe(op.card.tags);
    expect(cardOf(r.board, 'n1')).not.toBe(op.card);
  });

  it('returns a canonical board', () => {
    const r = ok(board(), [
      { op: 'addCard', card: { id: 'n1', x: 3.7, tags: [{ id: 't', label: 'goal' }] } },
      { op: 'addFrame', frame: { id: 'f2', cards: ['n1', 'ghost'] } },
    ]);
    expect(clean(r.board)).toEqual(r.board);
  });
});

// ---------------------------------------------------------------------------
// Seeded generated cases: random boards, one random op each.

const N = 400;

function genBoard(rng: Rng): Board {
  const n = rng.range(2, 6);
  const cards = Array.from({ length: n }, (_, i) => ({
    id: `c${i}`,
    x: rng.int(900),
    y: rng.int(900),
    title: `Card ${i}`,
    desc: rng.chance(0.5) ? 'alpha beta alpha' : 'gamma',
    done: rng.chance(0.2),
    ...(rng.chance(0.2) ? { status: 'focus' } : {}),
    tags: [
      ...(rng.chance(0.5)
        ? [{ id: `t${rng.int(3)}`, prop: 'type', label: rng.pick(['Goal', 'Risk']) }]
        : []),
      ...(rng.chance(0.5)
        ? [{ id: `u${rng.int(3)}`, prop: 'custom', label: rng.pick(['bug', 'Bug', 'idea']) }]
        : []),
    ],
    ...(rng.chance(0.3) ? { w: 200 + rng.int(300) } : {}),
  }));
  const ids = cards.map((c) => c.id);
  const frames = Array.from({ length: rng.int(3) }, (_, i) => ({
    id: `f${i}`,
    title: `Frame ${i}`,
    cards: ids.filter(() => rng.chance(0.4)),
  }));
  const links = Array.from({ length: rng.int(4) }, (_, i) => ({
    id: `l${i}`,
    a: rng.pick(ids),
    b: rng.pick(ids),
    dir: rng.pick(['forward', 'both', 'none']),
  }));
  const lanes = rng.chance(0.4)
    ? [
        { id: 'L0', title: 'Now', at: 100 },
        { id: 'L1', title: 'Next', at: 400 },
        { id: 'S0', title: 'Sub', at: 30, parent: 'L0', side: 1 },
      ]
    : undefined;
  return clean({
    cards,
    frames,
    links,
    ...(lanes ? { lanes, laneDir: rng.pick(['across', 'down']) } : {}),
  });
}

function genOp(rng: Rng, b: Board): Raw {
  const card = (): string => (rng.chance(0.1) ? 'ghost' : rng.pick(b.cards).id);
  const newId = (p: string): string => `${p}${rng.int(4)}`;
  const kinds: (() => Raw)[] = [
    () => ({
      op: 'addCard',
      card: {
        id: rng.chance(0.2) ? card() : newId('n'),
        title: 'Added',
        ...(rng.chance(0.5) ? { num: rng.pick([1, 2, 5, 40, 0]) } : {}),
      },
    }),
    () => ({
      op: 'patchCard',
      id: card(),
      set: { x: rng.int(900) + 0.4, title: 'P' },
      ...(rng.chance(0.5) ? { unset: ['w'] } : {}),
    }),
    () => ({
      op: 'setStatus',
      id: card(),
      status: rng.pick(['focus', 'active', 'done', 'dropped']),
    }),
    () => ({ op: 'editText', card: card(), field: 'desc', old: 'alpha', new: 'omega', all: true }),
    () => ({
      op: 'addTag',
      card: card(),
      tag: {
        id: `t${rng.int(5)}`,
        ...(rng.chance(0.7) ? { prop: rng.pick(['custom', 'type']) } : {}),
        label: rng.pick(['bug', 'goal', 'Risk', 'Open question', 'other']),
      },
    }),
    () =>
      rng.chance(0.5)
        ? { op: 'removeTag', card: card(), label: rng.pick([' BUG ', 'goal', 'none']) }
        : { op: 'removeTag', card: card(), tag: `t${rng.int(5)}` },
    () => ({ op: 'removeCard', id: card() }),
    () => ({ op: 'addLink', link: { id: newId('k'), a: card(), b: card() } }),
    () => ({ op: 'patchLink', id: rng.pick(['l0', 'l1', 'l2']), set: { dir: 'both', label: 'x' } }),
    () => ({ op: 'removeLink', id: rng.pick(['l0', 'l1', 'ghost']) }),
    () => ({ op: 'addFrame', frame: { id: newId('g'), cards: [card(), card()] } }),
    () => ({
      op: 'patchFrame',
      id: rng.pick(['f0', 'f1', 'ghost']),
      set: { status: rng.pick(['focus', 'active', 'done']) },
    }),
    () => ({ op: 'removeFrame', id: rng.pick(['f0', 'f1', 'ghost']) }),
    () => ({
      op: 'frameCards',
      frame: rng.pick(['f0', 'f1', 'ghost']),
      ...(rng.chance(0.6) ? { add: [rng.pick(b.cards).id] } : {}),
      remove: [card()],
    }),
    () => ({
      op: 'addLane',
      lane: rng.chance(0.7)
        ? { id: newId('M'), title: 'Lane', at: rng.int(500) }
        : { id: 'M9', title: 'S', at: 5, parent: 'L0', side: -1 },
      ...(rng.chance(0.5) ? { dir: rng.pick(['across', 'down']) } : {}),
    }),
    () => ({
      op: 'patchLane',
      id: rng.pick(['L0', 'L1', 'S0']),
      set: { title: 'Renamed', at: rng.int(500) },
    }),
    () => ({ op: 'removeLane', id: rng.pick(['L0', 'S0', 'ghost']) }),
    () => ({ op: 'renameBoard', name: rng.pick(['A', ' B ', '', 'Plan']) }),
  ];
  return rng.pick(kinds)();
}

describe('generated single-op changes', () => {
  it('applying an accepted op to its own result is a no-op that changes nothing', () => {
    const rng = makeRng(0xc4a9e5);
    let accepted = 0;
    for (let i = 0; i < N; i++) {
      const b = genBoard(rng);
      const ops = [genOp(rng, b)];
      const first = run(b, ops);
      if (!first.ok) continue;
      accepted++;
      const label = `case ${i}: ${JSON.stringify(ops)}`;
      const second = run(first.board, ops, first.meta);
      expect(second.ok, label).toBe(true);
      if (!second.ok) continue;
      expect(second.noop, label).toBe(true);
      expect(canon(second.board), label).toBe(canon(first.board));
      expect(second.meta, label).toEqual(first.meta);
    }
    expect(accepted).toBeGreaterThan(N / 4);
  });

  it('noop is true exactly when the cleaned board and the name did not change', () => {
    const rng = makeRng(0x51ab);
    let noops = 0;
    let changed = 0;
    for (let i = 0; i < N; i++) {
      const b = genBoard(rng);
      const ops = [genOp(rng, b)];
      const r = run(b, ops);
      if (!r.ok) continue;
      const same = canon(r.board) === canon(b) && r.meta.name === META.name;
      expect(r.noop, `case ${i}: ${JSON.stringify(ops)}`).toBe(same);
      if (r.noop) noops++;
      else changed++;
    }
    expect(noops).toBeGreaterThan(0);
    expect(changed).toBeGreaterThan(0);
  });

  it('results are canonical boards', () => {
    const rng = makeRng(0x7e57);
    for (let i = 0; i < N; i++) {
      const b = genBoard(rng);
      const r = run(b, [genOp(rng, b)]);
      if (r.ok) expect(clean(r.board), `case ${i}`).toEqual(r.board);
    }
  });

  it('a failing op after an accepted one rejects the whole change at its own index', () => {
    const rng = makeRng(0xa11);
    let checked = 0;
    for (let i = 0; i < N; i++) {
      const b = genBoard(rng);
      const op = genOp(rng, b);
      if (!run(b, [op]).ok) continue;
      checked++;
      const e = bad(b, [op, { op: 'patchCard', id: 'no-such-card', set: { x: 1 } }]);
      expect(e.op, `case ${i}: ${JSON.stringify(op)}`).toBe(1);
    }
    expect(checked).toBeGreaterThan(N / 4);
  });
});

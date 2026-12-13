// applyChange for links, frames, lanes and the board name
// (docs/specs/changes.md section 2).
import { describe, expect, it } from 'vitest';
import { bad, board, frameOf, laneBoard, laneOf, linkOf, META, ok } from './fixtures';

describe('addLink', () => {
  it('appends the link, with dir forward by default', () => {
    const r = ok(board(), [{ op: 'addLink', link: { id: 'l2', a: 'c2', b: 'c3' } }]);
    expect(r.board.links.map((l) => l.id)).toEqual(['l1', 'l2']);
    expect(linkOf(r.board, 'l2')).toEqual({ id: 'l2', a: 'c2', b: 'c3', dir: 'forward' });
    expect(r.noop).toBe(false);
  });

  it('keeps a given dir and the optional fields clean() accepts', () => {
    const r = ok(board(), [
      {
        op: 'addLink',
        link: { id: 'l2', a: 'c2', b: 'c3', dir: 'both', as: 'left', bs: 'top', label: ' why ' },
      },
      { op: 'addLink', link: { id: 'l3', a: 'c1', b: 'c3', dir: 'none' } },
    ]);
    expect(linkOf(r.board, 'l2')).toEqual({
      id: 'l2',
      a: 'c2',
      b: 'c3',
      dir: 'both',
      as: 'left',
      bs: 'top',
      label: 'why',
    });
    expect(linkOf(r.board, 'l3').dir).toBe('none');
  });

  it('is a no-op when the id exists', () => {
    const before = board();
    const r = ok(before, [{ op: 'addLink', link: { id: 'l1', a: 'c2', b: 'c3', dir: 'both' } }]);
    expect(r.noop).toBe(true);
    expect(r.board).toEqual(before);
  });

  it('rejects ends that are not cards, or that are the same card', () => {
    const l = (a: string, b: string) => ({ op: 'addLink', link: { id: 'l2', a, b } });
    expect(bad(board(), [l('c1', 'ghost')])).toMatchObject({ op: 0 });
    expect(bad(board(), [l('ghost', 'c1')])).toMatchObject({ op: 0 });
    expect(bad(board(), [l('c1', 'c1')])).toMatchObject({ op: 0 });
    expect(bad(board(), [{ op: 'removeLink', id: 'l1' }, l('c1', 'c1')]).op).toBe(1);
  });
});

describe('patchLink', () => {
  it('sets dir as bs label am bm', () => {
    const r = ok(board(), [
      {
        op: 'patchLink',
        id: 'l1',
        set: { dir: 'both', as: 'left', bs: 'right', label: 'because' },
      },
    ]);
    expect(linkOf(r.board, 'l1')).toEqual({
      id: 'l1',
      a: 'c1',
      b: 'c2',
      dir: 'both',
      as: 'left',
      bs: 'right',
      label: 'because',
    });
  });

  it('unsets as bs label', () => {
    const b = board({
      links: [{ id: 'l1', a: 'c1', b: 'c2', dir: 'forward', as: 'top', bs: 'left', label: 'x' }],
    });
    const r = ok(b, [{ op: 'patchLink', id: 'l1', unset: ['as', 'bs', 'label'] }]);
    expect(linkOf(r.board, 'l1')).toEqual({ id: 'l1', a: 'c1', b: 'c2', dir: 'forward' });
  });

  it('sets and unsets pins am and bm', () => {
    const pinCard = {
      id: 'c4',
      x: 0,
      y: 0,
      title: '',
      desc: '',
      image: { asset: 'img1', w: 100, h: 100 },
      marks: [{ id: 'p1', n: 1, x: 0.5, y: 0.5, note: '' }],
    };
    const b = board({
      cards: [...board().cards, pinCard],
      links: [{ id: 'l1', a: 'c4', b: 'c1', dir: 'forward' }],
    });
    const set = ok(b, [{ op: 'patchLink', id: 'l1', set: { am: 'p1' } }]);
    expect(linkOf(set.board, 'l1').am).toBe('p1');
    const unset = ok(set.board, [{ op: 'patchLink', id: 'l1', unset: ['am', 'bm'] }]);
    expect('am' in linkOf(unset.board, 'l1')).toBe(false);
  });

  it('rejects keys outside the lists', () => {
    for (const set of [{ a: 'c3' }, { b: 'c3' }, { id: 'x' }, { foo: 1 }]) {
      expect(bad(board(), [{ op: 'patchLink', id: 'l1', set }]).op).toBe(0);
    }
    for (const key of ['dir', 'a', 'b', 'id', 'foo']) {
      expect(bad(board(), [{ op: 'patchLink', id: 'l1', unset: [key] }]).op).toBe(0);
    }
  });

  it('rejects a missing link', () => {
    expect(bad(board(), [{ op: 'patchLink', id: 'ghost', set: { dir: 'both' } }]).op).toBe(0);
  });

  it('is a no-op when nothing changes', () => {
    const before = board();
    const r = ok(before, [
      { op: 'patchLink', id: 'l1', set: { dir: 'forward' }, unset: ['label', 'as'] },
    ]);
    expect(r.noop).toBe(true);
    expect(r.board).toEqual(before);
  });
});

describe('removeLink', () => {
  it('removes the link and keeps the cards', () => {
    const before = board();
    const r = ok(before, [{ op: 'removeLink', id: 'l1' }]);
    expect(r.board.links).toEqual([]);
    expect(r.board.cards).toEqual(before.cards);
  });

  it('is a no-op when the link is gone', () => {
    const before = board();
    const r = ok(before, [{ op: 'removeLink', id: 'ghost' }]);
    expect(r.noop).toBe(true);
    expect(r.board).toEqual(before);
  });
});

describe('addFrame', () => {
  it('appends the frame with clean() defaults', () => {
    const r = ok(board(), [{ op: 'addFrame', frame: { id: 'f2', title: 'Second' } }]);
    expect(r.board.frames.map((f) => f.id)).toEqual(['f1', 'f2']);
    expect(frameOf(r.board, 'f2')).toEqual({
      id: 'f2',
      title: 'Second',
      x: 0,
      y: 0,
      w: 320,
      h: 180,
      cards: [],
    });
  });

  it('keeps a status and the geometry it was given', () => {
    const r = ok(board(), [
      { op: 'addFrame', frame: { id: 'f2', x: 5, y: 6, w: 100, h: 500, status: 'focus' } },
    ]);
    expect(frameOf(r.board, 'f2')).toMatchObject({ x: 5, y: 6, w: 160, h: 500, status: 'focus' });
  });

  it('keeps only the card ids that exist', () => {
    const r = ok(board(), [
      { op: 'addFrame', frame: { id: 'f2', cards: ['c2', 'ghost', 'c3', 'nope'] } },
    ]);
    expect(frameOf(r.board, 'f2').cards).toEqual(['c2', 'c3']);
  });

  it('takes each card out of any other frame first', () => {
    const r = ok(board(), [{ op: 'addFrame', frame: { id: 'f2', cards: ['c1', 'c2'] } }]);
    expect(frameOf(r.board, 'f2').cards).toEqual(['c1', 'c2']);
    expect(frameOf(r.board, 'f1').cards).toEqual([]);
  });

  it('leaves the other frames and their other members alone', () => {
    const b = board({
      frames: [{ id: 'f1', title: 'A', cards: ['c1', 'c2'] }],
    });
    const r = ok(b, [{ op: 'addFrame', frame: { id: 'f2', cards: ['c2'] } }]);
    expect(frameOf(r.board, 'f1').cards).toEqual(['c1']);
    expect(frameOf(r.board, 'f2').cards).toEqual(['c2']);
  });

  it('is a no-op when the id exists', () => {
    const before = board();
    const r = ok(before, [{ op: 'addFrame', frame: { id: 'f1', title: 'Other', cards: ['c3'] } }]);
    expect(r.noop).toBe(true);
    expect(r.board).toEqual(before);
  });
});

describe('patchFrame', () => {
  it('sets title x y w h', () => {
    const r = ok(board(), [
      { op: 'patchFrame', id: 'f1', set: { title: 'New', x: 1, y: 2, w: 400, h: 300 } },
    ]);
    expect(frameOf(r.board, 'f1')).toMatchObject({
      title: 'New',
      x: 1,
      y: 2,
      w: 400,
      h: 300,
      cards: ['c1'],
    });
  });

  it('coerces the values as clean() does', () => {
    const r = ok(board(), [{ op: 'patchFrame', id: 'f1', set: { w: 10, h: 10 } }]);
    expect(frameOf(r.board, 'f1')).toMatchObject({ w: 160, h: 100 });
  });

  it.each(['focus', 'done', 'dropped'])('sets status %s', (status) => {
    const r = ok(board(), [{ op: 'patchFrame', id: 'f1', set: { status } }]);
    expect(frameOf(r.board, 'f1').status).toBe(status);
  });

  it('removes the status for active, and for unset', () => {
    const b = board({ frames: [{ id: 'f1', title: 'F', cards: ['c1'], status: 'done' }] });
    expect(frameOf(b, 'f1').status).toBe('done');
    const active = ok(b, [{ op: 'patchFrame', id: 'f1', set: { status: 'active' } }]);
    expect('status' in frameOf(active.board, 'f1')).toBe(false);
    const unset = ok(b, [{ op: 'patchFrame', id: 'f1', unset: ['status'] }]);
    expect('status' in frameOf(unset.board, 'f1')).toBe(false);
  });

  it('rejects keys outside the lists', () => {
    for (const set of [{ cards: ['c2'] }, { id: 'x' }, { foo: 1 }]) {
      expect(bad(board(), [{ op: 'patchFrame', id: 'f1', set }]).op).toBe(0);
    }
    for (const key of ['title', 'x', 'cards', 'id']) {
      expect(bad(board(), [{ op: 'patchFrame', id: 'f1', unset: [key] }]).op).toBe(0);
    }
  });

  it('rejects a missing frame', () => {
    expect(bad(board(), [{ op: 'patchFrame', id: 'ghost', set: { title: 'x' } }]).op).toBe(0);
  });

  it('is a no-op when nothing changes, including active on an active frame', () => {
    const before = board();
    const r = ok(before, [
      { op: 'patchFrame', id: 'f1', set: { title: 'Frame', status: 'active' }, unset: ['status'] },
    ]);
    expect(r.noop).toBe(true);
    expect(r.board).toEqual(before);
  });
});

describe('removeFrame', () => {
  it('removes the frame and keeps its cards', () => {
    const before = board();
    const r = ok(before, [{ op: 'removeFrame', id: 'f1' }]);
    expect(r.board.frames).toEqual([]);
    expect(r.board.cards).toEqual(before.cards);
  });

  it('is a no-op when the frame is gone', () => {
    const before = board();
    const r = ok(before, [{ op: 'removeFrame', id: 'ghost' }]);
    expect(r.noop).toBe(true);
    expect(r.board).toEqual(before);
  });
});

describe('frameCards', () => {
  const two = () =>
    board({
      frames: [
        { id: 'f1', title: 'A', cards: ['c1'] },
        { id: 'f2', title: 'B', cards: ['c2'] },
      ],
    });
  const fc = (extra: Record<string, unknown>) => ({ op: 'frameCards', frame: 'f1', ...extra });

  it('adds a card to the end of the member list', () => {
    const r = ok(two(), [fc({ add: ['c3'] })]);
    expect(frameOf(r.board, 'f1').cards).toEqual(['c1', 'c3']);
  });

  it('adds several cards in the order given', () => {
    const r = ok(board(), [fc({ add: ['c3', 'c2'] })]);
    expect(frameOf(r.board, 'f1').cards).toEqual(['c1', 'c3', 'c2']);
  });

  it('takes an added card out of any other frame', () => {
    const r = ok(two(), [fc({ add: ['c2'] })]);
    expect(frameOf(r.board, 'f1').cards).toEqual(['c1', 'c2']);
    expect(frameOf(r.board, 'f2').cards).toEqual([]);
    expect(r.board.frames.map((f) => f.id)).toEqual(['f1', 'f2']);
  });

  it('moves a card into an earlier frame as well as a later one', () => {
    const r = ok(two(), [{ op: 'frameCards', frame: 'f2', add: ['c1'] }]);
    expect(frameOf(r.board, 'f1').cards).toEqual([]);
    expect(frameOf(r.board, 'f2').cards).toEqual(['c2', 'c1']);
  });

  it('does not add a member twice, or move one that is already in', () => {
    const b = board({ frames: [{ id: 'f1', title: 'A', cards: ['c1', 'c2'] }] });
    const r = ok(b, [fc({ add: ['c1', 'c3', 'c3'] })]);
    expect(frameOf(r.board, 'f1').cards).toEqual(['c1', 'c2', 'c3']);
  });

  it('removes members, ignoring ids that are not members', () => {
    const b = board({ frames: [{ id: 'f1', title: 'A', cards: ['c1', 'c2', 'c3'] }] });
    const r = ok(b, [fc({ remove: ['c2', 'ghost', 'c3'] })]);
    expect(frameOf(r.board, 'f1').cards).toEqual(['c1']);
    expect(r.board.cards).toHaveLength(3);
  });

  it('adds and removes in one op', () => {
    const r = ok(two(), [fc({ add: ['c3'], remove: ['c1'] })]);
    expect(frameOf(r.board, 'f1').cards).toEqual(['c3']);
  });

  it('rejects an add of an id that is not a card, applying nothing', () => {
    const e = bad(two(), [fc({ add: ['c3', 'ghost'] })]);
    expect(e.op).toBe(0);
  });

  it('rejects a missing frame', () => {
    expect(bad(two(), [{ op: 'frameCards', frame: 'ghost', add: ['c1'] }]).op).toBe(0);
    expect(bad(two(), [{ op: 'frameCards', frame: 'ghost', remove: ['c1'] }]).op).toBe(0);
  });

  it('is a no-op when the cards are already members and the removed ones are not', () => {
    const before = two();
    const r = ok(before, [fc({ add: ['c1'], remove: ['c3'] })]);
    expect(r.noop).toBe(true);
    expect(r.board).toEqual(before);
  });
});

describe('addLane', () => {
  const lane = { id: 'L9', title: 'Later', at: 500 };

  it('adds the first lane, with laneDir across by default', () => {
    const r = ok(board(), [{ op: 'addLane', lane }]);
    expect(r.board.lanes).toEqual([lane]);
    expect(r.board.laneDir).toBe('across');
    expect(r.noop).toBe(false);
  });

  it('sets laneDir from dir when the board has no lanes yet', () => {
    expect(ok(board(), [{ op: 'addLane', lane, dir: 'down' }]).board.laneDir).toBe('down');
    expect(ok(board(), [{ op: 'addLane', lane, dir: 'across' }]).board.laneDir).toBe('across');
  });

  it('ignores dir on a board that has lanes', () => {
    const across = ok(laneBoard('across'), [{ op: 'addLane', lane, dir: 'down' }]);
    expect(across.board.laneDir).toBe('across');
    const down = ok(laneBoard('down'), [{ op: 'addLane', lane, dir: 'across' }]);
    expect(down.board.laneDir).toBe('down');
  });

  it('appends after the existing lanes', () => {
    const r = ok(laneBoard(), [{ op: 'addLane', lane }]);
    expect(r.board.lanes?.map((l) => l.id)).toEqual(['L1', 'L2', 'S1', 'L9']);
  });

  it('adds a sub-lane under an existing lane', () => {
    const sub = { id: 'S2', title: 'Sub two', at: 20, parent: 'L2', side: -1 };
    const r = ok(laneBoard(), [{ op: 'addLane', lane: sub }]);
    expect(laneOf(r.board, 'S2')).toEqual(sub);
  });

  it('adds a lane and a sub-lane under it in one change', () => {
    const r = ok(board(), [
      { op: 'addLane', lane },
      { op: 'addLane', lane: { id: 'S2', title: 'S', at: 1, parent: 'L9', side: 1 } },
    ]);
    expect(r.board.lanes?.map((l) => l.id)).toEqual(['L9', 'S2']);
  });

  it('is a no-op when the id exists', () => {
    const before = laneBoard();
    const r = ok(before, [{ op: 'addLane', lane: { id: 'L1', title: 'Other', at: 900 } }]);
    expect(r.noop).toBe(true);
    expect(r.board).toEqual(before);
  });

  it('rejects a lane that clean() would drop, as lane not kept', () => {
    const lanes: Record<string, unknown>[] = [
      { id: 'L9', title: '', at: 1 },
      { id: 'L9', title: '   ', at: 1 },
      { id: 'L9', at: 1 },
      { id: 'L9', title: 'x' },
      { id: 'L9', title: 'x', at: 'soon' },
      { id: 'L9', title: 'x', at: 1, parent: 'ghost', side: 1 },
      { id: 'L9', title: 'x', at: 1, parent: 'L1' },
    ];
    for (const l of lanes) {
      expect(
        bad(laneBoard(), [
          { op: 'removeLink', id: 'l1' },
          { op: 'addLane', lane: l },
        ]),
      ).toEqual({
        op: 1,
        reason: 'lane not kept',
      });
    }
  });

  it('rejects a sub-lane whose parent is not there yet', () => {
    const sub = { id: 'S2', title: 'S', at: 1, parent: 'L9', side: 1 };
    expect(bad(board(), [{ op: 'addLane', lane: sub }])).toEqual({
      op: 0,
      reason: 'lane not kept',
    });
  });
});

describe('patchLane', () => {
  it('sets title and at', () => {
    const r = ok(laneBoard(), [{ op: 'patchLane', id: 'L1', set: { title: 'Soon', at: 150 } }]);
    expect(laneOf(r.board, 'L1')).toEqual({ id: 'L1', title: 'Soon', at: 150 });
  });

  it('coerces the values as clean() does', () => {
    const r = ok(laneBoard(), [
      { op: 'patchLane', id: 'L1', set: { title: '  Soon  ', at: 150.4 } },
    ]);
    expect(laneOf(r.board, 'L1')).toMatchObject({ title: 'Soon', at: 150 });
  });

  it('keeps the sub-lanes of a patched lane', () => {
    const r = ok(laneBoard(), [{ op: 'patchLane', id: 'L1', set: { at: 5 } }]);
    expect(laneOf(r.board, 'S1')).toMatchObject({ parent: 'L1' });
  });

  it('rejects a change that would make clean() drop the lane', () => {
    for (const set of [{ title: '' }, { title: '   ' }]) {
      expect(bad(laneBoard(), [{ op: 'patchLane', id: 'L1', set }])).toEqual({
        op: 0,
        reason: 'lane not kept',
      });
    }
    expect(bad(laneBoard(), [{ op: 'patchLane', id: 'L1', set: { at: 'later' } }]).op).toBe(0);
  });

  it('rejects other keys', () => {
    for (const set of [{ parent: 'L2' }, { side: -1 }, { id: 'Z' }, { foo: 1 }]) {
      expect(bad(laneBoard(), [{ op: 'patchLane', id: 'S1', set }]).op).toBe(0);
    }
  });

  it('rejects a missing lane', () => {
    expect(bad(laneBoard(), [{ op: 'patchLane', id: 'ghost', set: { title: 'x' } }]).op).toBe(0);
    expect(bad(board(), [{ op: 'patchLane', id: 'L1', set: { title: 'x' } }]).op).toBe(0);
  });

  it('is a no-op when the values hold', () => {
    const before = laneBoard();
    const r = ok(before, [{ op: 'patchLane', id: 'L1', set: { title: 'Now', at: 100 } }]);
    expect(r.noop).toBe(true);
    expect(r.board).toEqual(before);
  });
});

describe('removeLane', () => {
  it('removes the lane and, through clean(), its sub-lanes', () => {
    const r = ok(laneBoard(), [{ op: 'removeLane', id: 'L1' }]);
    expect(r.board.lanes?.map((l) => l.id)).toEqual(['L2']);
  });

  it('removes a sub-lane alone', () => {
    const r = ok(laneBoard(), [{ op: 'removeLane', id: 'S1' }]);
    expect(r.board.lanes?.map((l) => l.id)).toEqual(['L1', 'L2']);
  });

  it('leaves no lanes or laneDir when the last lane goes', () => {
    const r = ok(laneBoard('down'), [
      { op: 'removeLane', id: 'L1' },
      { op: 'removeLane', id: 'L2' },
    ]);
    expect('lanes' in r.board).toBe(false);
    expect('laneDir' in r.board).toBe(false);
  });

  it('does not move cards', () => {
    const before = laneBoard();
    const r = ok(before, [{ op: 'removeLane', id: 'L1' }]);
    expect(r.board.cards).toEqual(before.cards);
  });

  it('is a no-op when the lane is gone', () => {
    const before = laneBoard();
    const r = ok(before, [{ op: 'removeLane', id: 'ghost' }]);
    expect(r.noop).toBe(true);
    expect(r.board).toEqual(before);
    expect(ok(board(), [{ op: 'removeLane', id: 'L1' }]).noop).toBe(true);
  });
});

describe('renameBoard', () => {
  it('sets the name in meta and leaves the board and createdAt alone', () => {
    const before = board();
    const r = ok(before, [{ op: 'renameBoard', name: 'Roadmap' }]);
    expect(r.meta).toEqual({ name: 'Roadmap', createdAt: META.createdAt });
    expect(r.board).toEqual(before);
    expect(r.noop).toBe(false);
  });

  it('reads the name as the app does: trimmed, blank is Untitled board, cut to 80', () => {
    expect(ok(board(), [{ op: 'renameBoard', name: '  Spaced  ' }]).meta.name).toBe('Spaced');
    expect(ok(board(), [{ op: 'renameBoard', name: '   ' }]).meta.name).toBe('Untitled board');
    expect(ok(board(), [{ op: 'renameBoard', name: '' }]).meta.name).toBe('Untitled board');
    expect(ok(board(), [{ op: 'renameBoard', name: 'n'.repeat(100) }]).meta.name).toBe(
      'n'.repeat(80),
    );
  });

  it('the last rename of a change wins', () => {
    const r = ok(board(), [
      { op: 'renameBoard', name: 'One' },
      { op: 'renameBoard', name: 'Two' },
    ]);
    expect(r.meta.name).toBe('Two');
  });

  it('is a no-op when the name already is that', () => {
    const before = board();
    const r = ok(before, [{ op: 'renameBoard', name: ' Plan ' }]);
    expect(r.noop).toBe(true);
    expect(r.meta).toEqual(META);
    expect(r.board).toEqual(before);
  });

  it('is a change when only the name differs', () => {
    expect(ok(board(), [{ op: 'renameBoard', name: 'plan' }]).noop).toBe(false);
  });
});

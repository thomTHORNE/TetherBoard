// remoteAction against what v1's snapshot handler does with the current board
// (lines 2994-3010): reopen when it was deleted remotely, park the remote body
// when busy, apply it when not, do nothing when it is our own write, an
// unsaved board, or a snapshot with pending writes. Every case runs v1's real
// handler through DbSession.push, which compares v1's resulting currentId,
// state, pendingRemote and lastSavedJson with the action.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadV1Oracle, type V1Oracle } from '../../support/v1-oracle';
import { body, card, deepFreeze, entry, mapOf, shape, type Entry, expectShape } from './helpers';
import { snap, useSessions, type Busy, type DbSession } from './rig';
import { remoteAction } from './subject';

const sessions = useSessions();

let oracle: V1Oracle;
beforeAll(async () => {
  oracle = await loadV1Oracle();
});
afterAll(async () => {
  await oracle.close();
});
const remoteBodyOf = (d: unknown): string => oracle.fn.remoteBody(d) as string;

const A0 = deepFreeze(body('Alpha', 100, { cards: [card('c1', 10, 20)] }));
const A1 = deepFreeze(body('Alpha', 100, { cards: [card('c1', 10, 20, { title: 'Edited' })] }));
const B0 = deepFreeze(body('Beta', 200, { cards: [card('b1', 5, 5)] }));
const C0 = deepFreeze(body('Gamma', 300));

const saved = (id: string, data: unknown): Entry => {
  const d = data as { name: string; createdAt: number };
  return entry(id, d.name, d.createdAt, data);
};

type Scene = {
  /** The boards v1 had, current board `current`. */
  boards: Entry[];
  current: string | null;
  /** v1's lastSavedJson: the body of this data, or null. */
  inSyncWith?: unknown;
  busy?: Busy;
};

async function scene(sc: Scene): Promise<DbSession> {
  const s = await sessions.primed({ boards: sc.boards, currentId: sc.current });
  if (sc.inSyncWith !== undefined) s.v1.set('lastSavedJson', remoteBodyOf(sc.inSyncWith));
  s.busy(sc.busy ?? 'none');
  return s;
}

const twoBoards = [saved('a', A0), saved('b', B0)];

describe('apply: the current board changed remotely and nothing is in the way', () => {
  it('replaces the state, meta and lastSavedJson with the remote body', async () => {
    const s = await scene({ boards: twoBoards, current: 'a', inSyncWith: A0 });
    const info = await s.push(
      snap([
        { id: 'a', data: A1 },
        { id: 'b', data: B0 },
      ]),
    );
    expectShape(info.action, { kind: 'apply', data: A1 });
    expect(JSON.stringify(s.v1.get('state'))).toContain('Edited');
  });

  it('lastSavedJson null (never saved by this page) counts as different', async () => {
    const s = await scene({ boards: twoBoards, current: 'a' });
    const info = await s.push(
      snap([
        { id: 'a', data: A0 },
        { id: 'b', data: B0 },
      ]),
    );
    expectShape(info.action, { kind: 'apply', data: A0 });
  });

  it('a rename or a createdAt change alone is a change', async () => {
    const cards = [card('c1', 10, 20)];
    for (const next of [body('Alpha 2', 100, { cards }), body('Alpha', 101, { cards })]) {
      const s = await scene({ boards: twoBoards, current: 'a', inSyncWith: A0 });
      const info = await s.push(
        snap([
          { id: 'a', data: deepFreeze(next) },
          { id: 'b', data: B0 },
        ]),
      );
      expect(info.action?.kind).toBe('apply');
    }
  });

  it('a change to another board only does not touch the current one', async () => {
    const s = await scene({ boards: twoBoards, current: 'a', inSyncWith: A0 });
    const info = await s.push(
      snap([
        { id: 'a', data: A0 },
        { id: 'b', data: C0 },
      ]),
    );
    expectShape(info.action, { kind: 'none' });
    expect(info.reason).toBe('same-body');
    // ...but the list does show the other board's new body.
    expect(s.boards().find(([k]) => k === 'b')?.[1].name).toBe('Gamma');
  });
});

describe('defer: busy, so the remote body is parked in pendingRemote', () => {
  it.each(['dirty', 'writing', 'interacting'] as const)('while %s', async (busy) => {
    const s = await scene({ boards: twoBoards, current: 'a', inSyncWith: A0, busy });
    const info = await s.push(
      snap([
        { id: 'a', data: A1 },
        { id: 'b', data: B0 },
      ]),
    );
    expectShape(info.action, { kind: 'defer', data: A1 });
    expect(s.v1.get('pendingRemote')).toBe(A1);
    expect(JSON.stringify(s.v1.get('state'))).not.toContain('Edited');
  });

  it('a newer remote body replaces the parked one', async () => {
    const s = await scene({ boards: twoBoards, current: 'a', inSyncWith: A0, busy: 'dirty' });
    const first = await s.push(snap([{ id: 'a', data: A1 }]));
    expectShape(first.action, { kind: 'defer', data: A1 });
    const A2 = deepFreeze(body('Alpha', 100, { cards: [card('c1', 99, 99)] }));
    const second = await s.push(snap([{ id: 'a', data: A2 }]));
    expectShape(second.action, { kind: 'defer', data: A2 });
    expect(s.v1.get('pendingRemote')).toBe(A2);
  });

  it('a body equal to lastSavedJson is not parked, and leaves an older parked body alone', async () => {
    const s = await scene({ boards: twoBoards, current: 'a', inSyncWith: A0, busy: 'dirty' });
    await s.push(snap([{ id: 'a', data: A1 }]));
    const same = await s.push(snap([{ id: 'a', data: A0 }]));
    expectShape(same.action, { kind: 'none' });
    expect(s.v1.get('pendingRemote')).toBe(A1);
  });

  it('busy does not matter when there is nothing to apply', async () => {
    for (const busy of ['dirty', 'writing', 'interacting'] as const) {
      const s = await scene({ boards: twoBoards, current: 'a', inSyncWith: A0, busy });
      const info = await s.push(snap([{ id: 'a', data: A0 }]));
      expectShape(info.action, { kind: 'none' });
      expect(s.v1.get('pendingRemote')).toBeNull();
    }
  });
});

describe('none', () => {
  it('a snapshot with pending writes is ignored for the current board, but the list refreshes', async () => {
    const s = await scene({ boards: twoBoards, current: 'a', inSyncWith: A0 });
    const info = await s.push(
      snap(
        [
          { id: 'a', data: A1 },
          { id: 'b', data: C0 },
        ],
        { hasPendingWrites: true },
      ),
    );
    expectShape(info.action, { kind: 'none' });
    expect(info.reason).toBe('pending-writes');
    expect(s.boards().find(([k]) => k === 'a')?.[1].data).toBe(A1);
    expect(s.boards().find(([k]) => k === 'b')?.[1].name).toBe('Gamma');
    expect(JSON.stringify(s.v1.get('state'))).not.toContain('Edited');
    // The confirmed snapshot that follows with the same body now applies.
    const confirmed = await s.push(
      snap([
        { id: 'a', data: A1 },
        { id: 'b', data: C0 },
      ]),
    );
    expectShape(confirmed.action, { kind: 'apply', data: A1 });
  });

  it('hasPendingWrites does not stop a remote deletion from reopening', async () => {
    const s = await scene({ boards: twoBoards, current: 'a', inSyncWith: A0 });
    const info = await s.push(snap([{ id: 'b', data: B0 }], { hasPendingWrites: true }));
    expectShape(info.action, { kind: 'reopen' });
    expect(s.v1.get('currentId')).toBe('b');
  });

  it('an unsaved current board is never replaced by a snapshot that lacks it', async () => {
    const draft = entry('n', 'Draft', 5, { cards: [], links: [] }, true);
    const s = await scene({ boards: [saved('a', A0), draft], current: 'n' });
    const info = await s.push(snap([{ id: 'a', data: A0 }]));
    expectShape(info.action, { kind: 'none' });
    expect(info.reason).toBe('unsaved');
    expect(s.boards().map(([k]) => k)).toEqual(['a', 'n']);
    expect(s.v1.get('currentId')).toBe('n');
  });

  it('no current board: only the list is refreshed', async () => {
    const s = await scene({ boards: twoBoards, current: null });
    const info = await s.push(snap([{ id: 'a', data: A1 }]));
    expectShape(info.action, { kind: 'none' });
    expect(info.reason).toBe('no-current');
    expect(s.boards().map(([k]) => k)).toEqual(['a']);
  });

  it('a current id v1 never listed (not hadCurrent) is left alone', async () => {
    const s = await scene({ boards: twoBoards, current: 'a' });
    s.v1.set('currentId', 'ghost');
    const info = await s.push(snap([{ id: 'a', data: A0 }]));
    expectShape(info.action, { kind: 'none' });
    expect(info.reason).toBe('no-current');
    expect(s.v1.get('currentId')).toBe('ghost');
  });

  it('an empty-string current id counts as no current board, even for a board with that id', async () => {
    // v1 tests `currentId && ...`, so '' is as good as null.
    const blank = entry('', 'Blank', 1, A0);
    const s = await scene({ boards: [blank], current: '' });
    expect(s.v1.get('currentId')).toBe('');
    const info = await s.push(snap([{ id: '', data: A1 }]));
    expectShape(info.action, { kind: 'none' });
    expect(s.v1.get('currentId')).toBe('');
    expect(s.boards()[0]?.[1].data).toBe(A1);
  });
});

describe('reopen: the current board was deleted by another viewer', () => {
  it('opens the oldest remaining board', async () => {
    const s = await scene({
      boards: [saved('a', A0), saved('b', B0), saved('c', C0)],
      current: 'a',
      inSyncWith: A0,
    });
    const info = await s.push(
      snap([
        { id: 'c', data: C0 },
        { id: 'b', data: B0 },
      ]),
    );
    expectShape(info.action, { kind: 'reopen' });
    expect(info.opened).toBe('b');
    expect(s.v1.get('currentId')).toBe('b');
  });

  it('with no board left, creates an unsaved "Untitled board"', async () => {
    const s = await scene({ boards: [saved('a', A0)], current: 'a', inSyncWith: A0 });
    const info = await s.push(snap([]));
    expectShape(info.action, { kind: 'reopen' });
    expect(info.created).toBe('Untitled board');
    expect(s.boards()).toHaveLength(1);
    expect(s.boards()[0]?.[1].unsaved).toBe(true);
  });

  it('wins over busy and over unsaved edits', async () => {
    for (const busy of ['dirty', 'writing', 'interacting'] as const) {
      const s = await scene({ boards: twoBoards, current: 'a', inSyncWith: A0, busy });
      const info = await s.push(snap([{ id: 'b', data: B0 }]));
      expectShape(info.action, { kind: 'reopen' }, busy);
      expect(s.v1.get('currentId'), busy).toBe('b');
    }
  });

  it('a name tie among the remaining boards is decided by name', async () => {
    const s = await scene({
      boards: [saved('a', A0), saved('z', body('Zed', 7)), saved('m', body('Mid', 7))],
      current: 'a',
    });
    const info = await s.push(
      snap([
        { id: 'z', data: body('Zed', 7) },
        { id: 'm', data: body('Mid', 7) },
      ]),
    );
    expect(info.opened).toBe('m');
  });

  // Suspected v1 bug 19: if the first save of a never-saved board fails at
  // commit, the platform first shows the board in a snapshot with pending
  // writes, then rolls it back. The first snapshot replaces the unsaved entry
  // with a saved one, so the rollback looks like a remote deletion and v1
  // reopens another board, dropping the board and its edits. Preserved.
  it('bug 19: a rolled-back first save looks like a remote deletion', async () => {
    const draft = entry('n', 'Draft', 5, { cards: [], links: [] }, true);
    const s = await scene({ boards: [saved('a', A0), draft], current: 'n' });
    const draftBody = deepFreeze(body('Draft', 5, { cards: [card('d1')] }));
    const pending = await s.push(
      snap(
        [
          { id: 'a', data: A0 },
          { id: 'n', data: draftBody },
        ],
        { hasPendingWrites: true },
      ),
    );
    expectShape(pending.action, { kind: 'none' });
    expect(s.boards().find(([k]) => k === 'n')?.[1].unsaved).toBe(false);
    const rolledBack = await s.push(snap([{ id: 'a', data: A0 }]));
    expectShape(rolledBack.action, { kind: 'reopen' });
    expect(rolledBack.opened).toBe('a');
    expect(s.boards().map(([k]) => k)).toEqual(['a']);
  });
});

describe('an unsaved board that the snapshot lists', () => {
  it('turns into a saved one, and its body is applied (v1 does not keep the local copy)', async () => {
    const draft = entry('n', 'Draft', 5, { cards: [], links: [] }, true);
    const s = await scene({ boards: [draft], current: 'n' });
    const remote = deepFreeze(body('Draft renamed', 5, { cards: [card('r1')] }));
    const info = await s.push(snap([{ id: 'n', data: remote }]));
    expectShape(info.action, { kind: 'apply', data: remote });
    expect(s.boards()[0]?.[1].unsaved).toBe(false);
  });
});

describe('bug 8: a body that is not stable as text is applied again on every snapshot', () => {
  it('an image card with no number: the same document applies twice', async () => {
    const unstable = deepFreeze(
      body('Img', 1, {
        cards: [{ id: 'i1', x: 0, y: 0, title: 'pic', image: { asset: 'asset-1', w: 10, h: 10 } }],
      }),
    );
    const s = await scene({ boards: [saved('a', unstable)], current: 'a' });
    const first = await s.push(snap([{ id: 'a', data: unstable }]));
    expect(first.action?.kind).toBe('apply');
    // lastSavedJson is now currentBody(), which is not remoteBody(unstable).
    expect(s.v1.get('lastSavedJson')).not.toBe(remoteBodyOf(unstable));
    const second = await s.push(snap([{ id: 'a', data: unstable }]));
    expect(second.action?.kind).toBe('apply');
  });

  it('a stable body is applied once and then recognised as ours', async () => {
    const s = await scene({ boards: [saved('a', A0)], current: 'a' });
    const first = await s.push(snap([{ id: 'a', data: A0 }]));
    expect(first.action?.kind).toBe('apply');
    expect(s.v1.get('lastSavedJson')).toBe(remoteBodyOf(A0));
    const second = await s.push(snap([{ id: 'a', data: A0 }]));
    expectShape(second.action, { kind: 'none' });
  });
});

describe('a snapshot that arrives while the first board is still opening', () => {
  it('sees no current board and only refreshes the list (v1 may then open nothing)', async () => {
    const s = await sessions.open();
    const first = [
      { id: 'a', data: A0 },
      { id: 'b', data: B0 },
    ];
    // finishLoad has started, but openBoard waits for flushNow: currentId is null.
    s.stub.deliver(snap(first));
    expect(s.v1.get('loaded')).toBe(true);
    expect(s.v1.get('currentId')).toBeNull();
    expectShape(
      remoteAction({
        currentId: null,
        hadCurrent: false,
        boards: mapOf([saved('b', B0)]),
        hasPendingWrites: false,
        lastSavedJson: null,
        busy: false,
      }),
      { kind: 'none' },
    );
    s.stub.deliver(snap([{ id: 'b', data: B0 }]));
    await s.settle();
    // openBoard('a') looks the board up again after waiting, and finds none.
    expect(s.v1.get('currentId')).toBeNull();
    expect(s.boards().map(([k]) => k)).toEqual(['b']);
  });
});

describe('remoteAction as a function', () => {
  const boards = mapOf([saved('a', A1), saved('b', B0)]);
  let input: Parameters<typeof remoteAction>[0];
  beforeAll(() => {
    input = {
      currentId: 'a',
      hadCurrent: true,
      boards,
      hasPendingWrites: false,
      lastSavedJson: remoteBodyOf(A0),
      busy: false,
    };
  });

  it('returns exactly the documented shapes', () => {
    expect(shape(remoteAction(input))).toBe(shape({ kind: 'apply', data: A1 }));
    expect(shape(remoteAction({ ...input, busy: true }))).toBe(shape({ kind: 'defer', data: A1 }));
    expect(shape(remoteAction({ ...input, hasPendingWrites: true }))).toBe('{"kind":"none"}');
    expect(shape(remoteAction({ ...input, boards: mapOf([saved('b', B0)]) }))).toBe(
      '{"kind":"reopen"}',
    );
  });

  it('data is the very object held by the board entry', () => {
    const action = remoteAction(input);
    expect(action.kind).toBe('apply');
    expect((action as { data: unknown }).data).toBe(boards.get('a')?.data);
  });

  it('reopen needs hadCurrent', () => {
    const gone = mapOf([saved('b', B0)]);
    expectShape(remoteAction({ ...input, boards: gone, hadCurrent: true }), {
      kind: 'reopen',
    });
    expectShape(remoteAction({ ...input, boards: gone, hadCurrent: false }), {
      kind: 'none',
    });
  });

  it('a null current id is always none', () => {
    expectShape(remoteAction({ ...input, currentId: null, hadCurrent: false }), {
      kind: 'none',
    });
    expectShape(remoteAction({ ...input, currentId: null, hadCurrent: true }), {
      kind: 'none',
    });
  });

  it('compares the cleaned remote body with lastSavedJson as text', () => {
    expectShape(remoteAction({ ...input, lastSavedJson: remoteBodyOf(A1) }), {
      kind: 'none',
    });
    expectShape(remoteAction({ ...input, lastSavedJson: remoteBodyOf(A1) + ' ' }), {
      kind: 'apply',
      data: A1,
    });
    expectShape(remoteAction({ ...input, lastSavedJson: null }), {
      kind: 'apply',
      data: A1,
    });
  });

  it('does not change its input', () => {
    const before = shape(input);
    remoteAction(input);
    expect(shape(input)).toBe(before);
  });
});

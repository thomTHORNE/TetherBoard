// remoteAction: what v1's snapshot handler does with the current board (lines
// 2994-3010): reopen when it was deleted remotely, park the remote body when
// busy, apply it when not, do nothing when it is our own write, an unsaved
// board, or a snapshot with pending writes. Every case runs the handler's
// steps through DbSession.push, which records remoteAction's answer and applies
// it to the model's currentId, state, pendingRemote and lastSavedJson.
import { describe, expect, it } from 'vitest';
import { remoteBody } from '../../../src/schema/body';
import { useSnapshot } from '../shared/snapshot';
import { body, card, deepFreeze, entry, mapOf, shape, type Entry, expectShape } from './helpers';
import { snapOf, useSessions, type Busy, type DbSession } from './rig';
import { remoteAction } from './subject';

const snap = useSnapshot();
const sessions = useSessions(snap);
const remoteBodyOf = (d: unknown): string => remoteBody(d);

const A0 = deepFreeze(body('Alpha', 100, { cards: [card('c1', 10, 20)] }));
const A1 = deepFreeze(body('Alpha', 100, { cards: [card('c1', 10, 20, { title: 'Edited' })] }));
const B0 = deepFreeze(body('Beta', 200, { cards: [card('b1', 5, 5)] }));
const C0 = deepFreeze(body('Gamma', 300));

const saved = (id: string, data: unknown): Entry => {
  const d = data as { name: string; createdAt: number };
  return entry(id, d.name, d.createdAt, data);
};

type Scene = {
  /** The boards the page had, current board `current`. */
  boards: Entry[];
  current: string | null;
  /** the page's lastSavedJson: the body of this data, or null. */
  inSyncWith?: unknown;
  busy?: Busy;
};

function scene(sc: Scene): DbSession {
  const s = sessions.primed({ boards: sc.boards, currentId: sc.current });
  if (sc.inSyncWith !== undefined) s.set('lastSavedJson', remoteBodyOf(sc.inSyncWith));
  s.busy(sc.busy ?? 'none');
  return s;
}

const twoBoards = [saved('a', A0), saved('b', B0)];

describe('apply: the current board changed remotely and nothing is in the way', () => {
  it('replaces the state, meta and lastSavedJson with the remote body', () => {
    const s = scene({ boards: twoBoards, current: 'a', inSyncWith: A0 });
    const info = s.push(
      snapOf([
        { id: 'a', data: A1 },
        { id: 'b', data: B0 },
      ]),
    );
    expectShape(info.action, { kind: 'apply', data: A1 });
    expect(JSON.stringify(s.get('state'))).toContain('Edited');
  });

  it('lastSavedJson null (never saved by this page) counts as different', () => {
    const s = scene({ boards: twoBoards, current: 'a' });
    const info = s.push(
      snapOf([
        { id: 'a', data: A0 },
        { id: 'b', data: B0 },
      ]),
    );
    expectShape(info.action, { kind: 'apply', data: A0 });
  });

  it('a rename or a createdAt change alone is a change', () => {
    const cards = [card('c1', 10, 20)];
    for (const next of [body('Alpha 2', 100, { cards }), body('Alpha', 101, { cards })]) {
      const s = scene({ boards: twoBoards, current: 'a', inSyncWith: A0 });
      const info = s.push(
        snapOf([
          { id: 'a', data: deepFreeze(next) },
          { id: 'b', data: B0 },
        ]),
      );
      expect(info.action?.kind).toBe('apply');
    }
  });

  it('a change to another board only does not touch the current one', () => {
    const s = scene({ boards: twoBoards, current: 'a', inSyncWith: A0 });
    const info = s.push(
      snapOf([
        { id: 'a', data: A0 },
        { id: 'b', data: C0 },
      ]),
    );
    expectShape(info.action, { kind: 'none' });
    expect(info.reason).toBe('same-body');
    // ...but the list does show the other board's new body.
    expect(s.boardList().find(([k]) => k === 'b')?.[1].name).toBe('Gamma');
  });
});

describe('defer: busy, so the remote body is parked in pendingRemote', () => {
  it.each(['dirty', 'writing', 'interacting'] as const)('while %s', (busy) => {
    const s = scene({ boards: twoBoards, current: 'a', inSyncWith: A0, busy });
    const info = s.push(
      snapOf([
        { id: 'a', data: A1 },
        { id: 'b', data: B0 },
      ]),
    );
    expectShape(info.action, { kind: 'defer', data: A1 });
    expect(s.get('pendingRemote')).toBe(A1);
    expect(JSON.stringify(s.get('state'))).not.toContain('Edited');
  });

  it('a newer remote body replaces the parked one', () => {
    const s = scene({ boards: twoBoards, current: 'a', inSyncWith: A0, busy: 'dirty' });
    const first = s.push(snapOf([{ id: 'a', data: A1 }]));
    expectShape(first.action, { kind: 'defer', data: A1 });
    const A2 = deepFreeze(body('Alpha', 100, { cards: [card('c1', 99, 99)] }));
    const second = s.push(snapOf([{ id: 'a', data: A2 }]));
    expectShape(second.action, { kind: 'defer', data: A2 });
    expect(s.get('pendingRemote')).toBe(A2);
  });

  it('a body equal to lastSavedJson is not parked, and leaves an older parked body alone', () => {
    const s = scene({ boards: twoBoards, current: 'a', inSyncWith: A0, busy: 'dirty' });
    s.push(snapOf([{ id: 'a', data: A1 }]));
    const same = s.push(snapOf([{ id: 'a', data: A0 }]));
    expectShape(same.action, { kind: 'none' });
    expect(s.get('pendingRemote')).toBe(A1);
  });

  it('busy does not matter when there is nothing to apply', () => {
    for (const busy of ['dirty', 'writing', 'interacting'] as const) {
      const s = scene({ boards: twoBoards, current: 'a', inSyncWith: A0, busy });
      const info = s.push(snapOf([{ id: 'a', data: A0 }]));
      expectShape(info.action, { kind: 'none' });
      expect(s.get('pendingRemote')).toBeNull();
    }
  });
});

describe('none', () => {
  it('a snapshot with pending writes is ignored for the current board, but the list refreshes', () => {
    const s = scene({ boards: twoBoards, current: 'a', inSyncWith: A0 });
    const info = s.push(
      snapOf(
        [
          { id: 'a', data: A1 },
          { id: 'b', data: C0 },
        ],
        { hasPendingWrites: true },
      ),
    );
    expectShape(info.action, { kind: 'none' });
    expect(info.reason).toBe('pending-writes');
    expect(s.boardList().find(([k]) => k === 'a')?.[1].data).toBe(A1);
    expect(s.boardList().find(([k]) => k === 'b')?.[1].name).toBe('Gamma');
    expect(JSON.stringify(s.get('state'))).not.toContain('Edited');
    // The confirmed snapshot that follows with the same body now applies.
    const confirmed = s.push(
      snapOf([
        { id: 'a', data: A1 },
        { id: 'b', data: C0 },
      ]),
    );
    expectShape(confirmed.action, { kind: 'apply', data: A1 });
  });

  it('hasPendingWrites does not stop a remote deletion from reopening', () => {
    const s = scene({ boards: twoBoards, current: 'a', inSyncWith: A0 });
    const info = s.push(snapOf([{ id: 'b', data: B0 }], { hasPendingWrites: true }));
    expectShape(info.action, { kind: 'reopen' });
    expect(s.get('currentId')).toBe('b');
  });

  it('an unsaved current board is never replaced by a snapshot that lacks it', () => {
    const draft = entry('n', 'Draft', 5, { cards: [], links: [] }, true);
    const s = scene({ boards: [saved('a', A0), draft], current: 'n' });
    const info = s.push(snapOf([{ id: 'a', data: A0 }]));
    expectShape(info.action, { kind: 'none' });
    expect(info.reason).toBe('unsaved');
    expect(s.boardList().map(([k]) => k)).toEqual(['a', 'n']);
    expect(s.get('currentId')).toBe('n');
  });

  it('no current board: only the list is refreshed', () => {
    const s = scene({ boards: twoBoards, current: null });
    const info = s.push(snapOf([{ id: 'a', data: A1 }]));
    expectShape(info.action, { kind: 'none' });
    expect(info.reason).toBe('no-current');
    expect(s.boardList().map(([k]) => k)).toEqual(['a']);
  });

  it('a current id v1 never listed (not hadCurrent) is left alone', () => {
    const s = scene({ boards: twoBoards, current: 'a' });
    s.set('currentId', 'ghost');
    const info = s.push(snapOf([{ id: 'a', data: A0 }]));
    expectShape(info.action, { kind: 'none' });
    expect(info.reason).toBe('no-current');
    expect(s.get('currentId')).toBe('ghost');
  });

  it('an empty-string current id counts as no current board, even for a board with that id', () => {
    // v1 tests `currentId && ...`, so '' is as good as null.
    const blank = entry('', 'Blank', 1, A0);
    const s = scene({ boards: [blank], current: '' });
    expect(s.get('currentId')).toBe('');
    const info = s.push(snapOf([{ id: '', data: A1 }]));
    expectShape(info.action, { kind: 'none' });
    expect(s.get('currentId')).toBe('');
    expect(s.boardList()[0]?.[1].data).toBe(A1);
  });
});

describe('reopen: the current board was deleted by another viewer', () => {
  it('opens the oldest remaining board', () => {
    const s = scene({
      boards: [saved('a', A0), saved('b', B0), saved('c', C0)],
      current: 'a',
      inSyncWith: A0,
    });
    const info = s.push(
      snapOf([
        { id: 'c', data: C0 },
        { id: 'b', data: B0 },
      ]),
    );
    expectShape(info.action, { kind: 'reopen' });
    expect(info.opened).toBe('b');
    expect(s.get('currentId')).toBe('b');
  });

  it('with no board left, creates an unsaved "Untitled board"', () => {
    const s = scene({ boards: [saved('a', A0)], current: 'a', inSyncWith: A0 });
    const info = s.push(snapOf([]));
    expectShape(info.action, { kind: 'reopen' });
    expect(info.created).toBe('Untitled board');
    expect(s.boardList()).toHaveLength(1);
    expect(s.boardList()[0]?.[1].unsaved).toBe(true);
  });

  it('wins over busy and over unsaved edits', () => {
    for (const busy of ['dirty', 'writing', 'interacting'] as const) {
      const s = scene({ boards: twoBoards, current: 'a', inSyncWith: A0, busy });
      const info = s.push(snapOf([{ id: 'b', data: B0 }]));
      expectShape(info.action, { kind: 'reopen' }, busy);
      expect(s.get('currentId'), busy).toBe('b');
    }
  });

  it('a name tie among the remaining boards is decided by name', () => {
    const s = scene({
      boards: [saved('a', A0), saved('z', body('Zed', 7)), saved('m', body('Mid', 7))],
      current: 'a',
    });
    const info = s.push(
      snapOf([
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
  it('bug 19: a rolled-back first save looks like a remote deletion', () => {
    const draft = entry('n', 'Draft', 5, { cards: [], links: [] }, true);
    const s = scene({ boards: [saved('a', A0), draft], current: 'n' });
    const draftBody = deepFreeze(body('Draft', 5, { cards: [card('d1')] }));
    const pending = s.push(
      snapOf(
        [
          { id: 'a', data: A0 },
          { id: 'n', data: draftBody },
        ],
        { hasPendingWrites: true },
      ),
    );
    expectShape(pending.action, { kind: 'none' });
    expect(s.boardList().find(([k]) => k === 'n')?.[1].unsaved).toBe(false);
    const rolledBack = s.push(snapOf([{ id: 'a', data: A0 }]));
    expectShape(rolledBack.action, { kind: 'reopen' });
    expect(rolledBack.opened).toBe('a');
    expect(s.boardList().map(([k]) => k)).toEqual(['a']);
  });
});

describe('an unsaved board that the snapshot lists', () => {
  it('turns into a saved one, and its body is applied (v1 does not keep the local copy)', () => {
    const draft = entry('n', 'Draft', 5, { cards: [], links: [] }, true);
    const s = scene({ boards: [draft], current: 'n' });
    const remote = deepFreeze(body('Draft renamed', 5, { cards: [card('r1')] }));
    const info = s.push(snapOf([{ id: 'n', data: remote }]));
    expectShape(info.action, { kind: 'apply', data: remote });
    expect(s.boardList()[0]?.[1].unsaved).toBe(false);
  });
});

describe('bug 8: a body that is not stable as text is applied again on every snapshot', () => {
  it('an image card with no number: the same document applies twice', () => {
    const unstable = deepFreeze(
      body('Img', 1, {
        cards: [{ id: 'i1', x: 0, y: 0, title: 'pic', image: { asset: 'asset-1', w: 10, h: 10 } }],
      }),
    );
    const s = scene({ boards: [saved('a', unstable)], current: 'a' });
    const first = s.push(snapOf([{ id: 'a', data: unstable }]));
    expect(first.action?.kind).toBe('apply');
    // lastSavedJson is now currentBody(), which is not remoteBody(unstable).
    expect(s.get('lastSavedJson')).not.toBe(remoteBodyOf(unstable));
    const second = s.push(snapOf([{ id: 'a', data: unstable }]));
    expect(second.action?.kind).toBe('apply');
  });

  it('a stable body is applied once and then recognised as ours', () => {
    const s = scene({ boards: [saved('a', A0)], current: 'a' });
    const first = s.push(snapOf([{ id: 'a', data: A0 }]));
    expect(first.action?.kind).toBe('apply');
    expect(s.get('lastSavedJson')).toBe(remoteBodyOf(A0));
    const second = s.push(snapOf([{ id: 'a', data: A0 }]));
    expectShape(second.action, { kind: 'none' });
  });
});

describe('a snapshot that arrives while the first board is still opening', () => {
  it('sees no current board and only refreshes the list (v1 may then open nothing)', () => {
    // finishLoad has started, but openBoard waits for flushNow: currentId is null.
    const action = remoteAction({
      currentId: null,
      hadCurrent: false,
      boards: mapOf([saved('b', B0)]),
      hasPendingWrites: false,
      lastSavedJson: null,
      busy: false,
    });
    snap.add(action);
    expectShape(action, { kind: 'none' });
  });
});

describe('remoteAction as a function', () => {
  const boards = mapOf([saved('a', A1), saved('b', B0)]);
  const input: Parameters<typeof remoteAction>[0] = {
    currentId: 'a',
    hadCurrent: true,
    boards,
    hasPendingWrites: false,
    lastSavedJson: remoteBodyOf(A0),
    busy: false,
  };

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

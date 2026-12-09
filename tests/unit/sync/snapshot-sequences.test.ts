// Seeded random snapshot sequences through v1's real snapshot handler. Each
// sequence is a fresh v1, a server of random boards (messy bodies), and a run
// of snapshots with random flags while the test also perturbs v1 (busy flags,
// unsaved boards, a switched board, a body that already matches
// lastSavedJson, a current id v1 never listed). DbSession.push compares v1's
// boards, currentId, state, pendingRemote, lastSavedJson and #status with
// skipSnapshot, mergeSnapshot, pickInitialBoard, remoteAction and
// compareBoards after every step.
import { describe, expect, it } from 'vitest';
import { genData, IDS } from './gen';
import { deepFreeze, entry, makeRng, type Entry } from './helpers';
import { DbSession, snap, tally, type Busy, type Snap, type SnapDoc } from './rig';

const BUSY: readonly Busy[] = [
  'none',
  'none',
  'none',
  'none',
  'none',
  'none',
  'dirty',
  'writing',
  'interacting',
  'interacting',
];

const defers = new Map<string, number>();

async function runSequence(seed: number): Promise<void> {
  const rng = makeRng(seed);
  const s = await DbSession.open();
  try {
    const server = new Map<string, unknown>();
    const put = (id: string): void => {
      server.set(id, deepFreeze(genData(rng)));
    };
    for (const id of rng.shuffle(IDS).slice(0, rng.range(0, 4))) put(id);
    const docsOf = (): SnapDoc[] => rng.shuffle([...server]).map(([id, data]) => ({ id, data }));
    const flags = (): Pick<Snap, 'fromCache' | 'hasPendingWrites'> => ({
      fromCache: rng.chance(0.25),
      hasPendingWrites: rng.chance(0.25),
    });

    // What finishLoad's pickInitialBoard reads.
    s.seedLoad({
      hash: rng.chance(0.6) ? '' : '#b-' + rng.pick([...IDS, 'missing']),
      last: rng.chance(0.5) ? null : rng.pick([...IDS, 'missing', '']),
    });

    // Before the first answer: empty cached snapshots are ignored.
    for (let i = rng.pick([0, 1, 2]); i > 0; i--) {
      const stale: Snap = rng.chance(0.2)
        ? snap(docsOf(), { fromCache: true, empty: true })
        : snap([], { fromCache: true, hasPendingWrites: rng.chance(0.3) });
      const info = await s.push(stale);
      expect(info.skipped).toBe(true);
    }
    // The snapshot that loads: a cached non-empty one, or a confirmed one.
    const loading = snap(docsOf(), {
      fromCache: server.size > 0 && rng.chance(0.4),
      hasPendingWrites: rng.chance(0.1),
    });
    const first = await s.push(loading);
    expect(first.loadedNow).toBe(true);

    for (let step = rng.range(2, 7); step > 0; step--) {
      // ---- the server changes
      for (let ops = rng.pick([0, 1, 1, 2]); ops > 0; ops--) {
        const cur = s.v1.get('currentId') as string | null;
        const r = rng.next();
        if (r < 0.3 && cur && server.has(cur)) put(cur);
        else if (r < 0.4 && cur && server.has(cur)) {
          const d = server.get(cur);
          if (d && typeof d === 'object' && !Array.isArray(d))
            server.set(
              cur,
              deepFreeze({ ...(d as object), name: rng.pick(['Renamed', 'Zed', '']) }),
            );
        } else if (r < 0.55) {
          const free = IDS.filter((id) => !server.has(id));
          if (free.length) put(rng.pick(free));
        } else if (r < 0.7 && cur) server.delete(cur);
        else if (r < 0.8 && server.size) server.delete(rng.pick([...server.keys()]));
        else if (r < 0.83) server.clear();
      }

      // ---- v1 is perturbed (with the busy flags off, so these finish)
      s.busy('none');
      const boards = s.v1.get('boards') as Map<string, Entry>;
      if (rng.chance(0.12)) {
        const id = rng.chance(0.5) ? rng.pick(IDS) : 'u' + rng.int(3);
        s.addBoard(entry(id, 'Draft ' + id, rng.pick([0, 5, 50]), { cards: [], links: [] }, true));
      }
      if (rng.chance(0.06)) {
        void s.v1.fn.createBoard('Local draft', true);
        await s.v1.advance(0);
      }
      if (rng.chance(0.08) && boards.size) {
        void s.v1.fn.openBoard(rng.pick([...boards.keys()]));
        await s.v1.advance(0);
      }
      const cur = s.v1.get('currentId') as string | null;
      if (rng.chance(0.03)) s.v1.set('currentId', 'ghost');
      else if (cur && server.has(cur) && rng.chance(0.3)) {
        // The remote body is the one v1 last saved.
        s.v1.set('lastSavedJson', s.v1.fn.remoteBody(server.get(cur)));
      }

      // ---- the snapshot
      const kind = rng.pick(BUSY);
      s.busy(kind);
      const info = await s.push(snap(docsOf(), flags()));
      if (info.action?.kind === 'defer') defers.set(kind, (defers.get(kind) ?? 0) + 1);
    }
    expect(s.v1.errors).toEqual([]);
  } finally {
    await s.close();
  }
}

const PER_CHUNK = 50;
const CHUNKS = 6;

describe('random snapshot sequences against v1', () => {
  for (let c = 0; c < CHUNKS; c++) {
    it(
      `sequences ${c * PER_CHUNK} to ${(c + 1) * PER_CHUNK - 1}`,
      { timeout: 120_000 },
      async () => {
        for (let i = 0; i < PER_CHUNK; i++) {
          const seed = 0x51ced000 + c * PER_CHUNK + i;
          try {
            await runSequence(seed);
          } catch (e) {
            throw new Error(`sequence with seed ${seed} failed`, { cause: e });
          }
        }
      },
    );
  }

  it('the corpus reached every branch of the handler', () => {
    const need = [
      'skip',
      'load-open',
      'load-create',
      'reopen-open',
      'reopen-create',
      'apply',
      'defer',
      'none:no-current',
      'none:unsaved',
      'none:pending-writes',
      'none:same-body',
    ];
    for (const key of need) expect(tally.get(key) ?? 0, key).toBeGreaterThanOrEqual(5);
    for (const kind of ['dirty', 'writing', 'interacting'])
      expect(defers.get(kind) ?? 0, `defer while ${kind}`).toBeGreaterThanOrEqual(3);
  });
});

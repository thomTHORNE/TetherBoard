// Seeded random snapshot sequences through the model of the page's snapshot
// handler. Each sequence is a fresh page, a server of random boards (messy
// bodies), and a run of snapshots with random flags while the test also
// perturbs the page (busy flags, unsaved boards, a switched board, a body that
// already matches lastSavedJson, a current id the page never listed).
// DbSession.push records what skipSnapshot, mergeSnapshot, pickInitialBoard,
// remoteAction and compareBoards answer at every step, and applies it.
import { describe, expect, it } from 'vitest';
import { remoteBody } from '../../../src/schema/body';
import { useSnapshot } from '../shared/snapshot';
import { genData, IDS } from './gen';
import { deepFreeze, entry, makeRng } from './helpers';
import { DbSession, snapOf, tally, type Busy, type Snap, type SnapDoc } from './rig';

const rec = useSnapshot();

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

function runSequence(seed: number): void {
  const rng = makeRng(seed);
  const s = DbSession.open(rec);
  {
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
        ? snapOf(docsOf(), { fromCache: true, empty: true })
        : snapOf([], { fromCache: true, hasPendingWrites: rng.chance(0.3) });
      const info = s.push(stale);
      expect(info.skipped).toBe(true);
    }
    // The snapshot that loads: a cached non-empty one, or a confirmed one.
    const loading = snapOf(docsOf(), {
      fromCache: server.size > 0 && rng.chance(0.4),
      hasPendingWrites: rng.chance(0.1),
    });
    const first = s.push(loading);
    expect(first.loadedNow).toBe(true);

    for (let step = rng.range(2, 7); step > 0; step--) {
      // ---- the server changes
      for (let ops = rng.pick([0, 1, 1, 2]); ops > 0; ops--) {
        const cur = s.currentId;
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
      const boards = s.boards;
      if (rng.chance(0.12)) {
        const id = rng.chance(0.5) ? rng.pick(IDS) : 'u' + rng.int(3);
        s.addBoard(entry(id, 'Draft ' + id, rng.pick([0, 5, 50]), { cards: [], links: [] }, true));
      }
      if (rng.chance(0.06)) {
        s.createBoard('Local draft');
      }
      if (rng.chance(0.08) && boards.size) {
        s.openBoard(rng.pick([...boards.keys()]));
      }
      const cur = s.currentId;
      if (rng.chance(0.03)) s.set('currentId', 'ghost');
      else if (cur && server.has(cur) && rng.chance(0.3)) {
        // The remote body is the one v1 last saved.
        s.set('lastSavedJson', remoteBody(server.get(cur)));
      }

      // ---- the snapshot
      const kind = rng.pick(BUSY);
      s.busy(kind);
      const info = s.push(snapOf(docsOf(), flags()));
      if (info.action?.kind === 'defer') defers.set(kind, (defers.get(kind) ?? 0) + 1);
    }
  }
}

const PER_CHUNK = 50;
const CHUNKS = 6;

describe('random snapshot sequences', () => {
  for (let c = 0; c < CHUNKS; c++) {
    it(`sequences ${c * PER_CHUNK} to ${(c + 1) * PER_CHUNK - 1}`, { timeout: 120_000 }, () => {
      for (let i = 0; i < PER_CHUNK; i++) {
        const seed = 0x51ced000 + c * PER_CHUNK + i;
        try {
          runSequence(seed);
        } catch (e) {
          throw new Error(`sequence with seed ${seed} failed`, { cause: e });
        }
      }
    });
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

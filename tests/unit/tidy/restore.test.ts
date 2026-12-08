// restoreTidy against v1's undoTidy. Each test tidies a board with v1, lets the
// test change v1's board the way a user could before pressing Undo (add or
// delete links and cards, edit a label, switch boards), runs v1's undoTidy and
// compares restoreTidy's `{ target, links }` with what v1 animated to and kept.
import { describe, expect, it } from 'vitest';
import { checkRestore, type Mutation } from './rig';
import {
  card,
  genScene,
  link,
  makeRng,
  useHarness,
  type Rec,
  type Rng,
  type Scene,
} from './helpers';
import { loose, SIX, TWELVE } from './scenes';

const hx = useHarness();
const SLOW = 300_000;

/** The e2e board with real link fields: sides, directions, a label and a pin. */
const SIDED: Scene = {
  cards: SIX.cards.map((c) => ({ ...c })),
  links: [
    link('l1', 'A', 'B', { dir: 'forward', as: 'left', bs: 'right', label: 'one' }),
    link('l2', 'A', 'C', { dir: 'both', as: 'right', bs: 'left' }),
    link('l3', 'D', 'A', { dir: 'none', as: 'top', bs: 'bottom', am: 'p1' }),
  ],
};

const ids = (links: Rec[]): string[] => links.map((l) => l.id as string);

describe('undoTidy: nothing changed since the tidy', () => {
  it('every link comes back, with the sides it had before the tidy', async () => {
    const run = await checkRestore(hx(), SIDED, 'plain', undefined, { sentinel: false });
    expect(ids(run.linksAfter)).toEqual(['l1', 'l2', 'l3']);
    expect(run.linksAfter.map((l) => l.as)).toEqual(['left', 'right', 'top']);
    expect(run.positionsAfter.map((p) => [p.x, p.y])).toEqual(SIDED.cards.map((c) => [c.x, c.y]));
  });

  it('the 12 card board', async () => {
    await checkRestore(hx(), TWELVE, 'twelve');
  });

  it('a board without links', async () => {
    const run = await checkRestore(hx(), loose(6, 4), 'loose');
    expect(run.linksAfter).toEqual([]);
  });

  it('fractional positions: the target holds them as they were, the card ends up rounded', async () => {
    const run = await checkRestore(
      hx(),
      { cards: [card('a', 10.5, -3.25), card('b', 200.4, 7.5)], links: [link('l', 'a', 'b')] },
      'fractions',
    );
    expect(run.target).toEqual([
      ['a', { x: 10.5, y: -3.25 }],
      ['b', { x: 200.4, y: 7.5 }],
    ]);
    expect(run.positionsAfter.map((p) => [p.x, p.y])).toEqual([
      [11, -3],
      [200, 8],
    ]);
  });
});

describe('undoTidy: the board changed since the tidy', () => {
  // v1-quirk (modules.md section 8, bug 2): undoTidy puts back the snapshot's
  // links, keeping only those whose id still exists. A link created after the
  // tidy is not in the snapshot, so Undo deletes it.
  it('a link made after the tidy is dropped', async () => {
    const run = await checkRestore(
      hx(),
      SIDED,
      'new link',
      ({ state, v1 }) => {
        state.links.push(
          v1({ id: 'new', a: 'B', b: 'C', dir: 'forward', as: 'right', bs: 'left' }),
        );
      },
      { sentinel: false },
    );
    expect(ids(run.linksBefore)).toEqual(['l1', 'l2', 'l3', 'new']);
    expect(ids(run.linksAfter)).toEqual(['l1', 'l2', 'l3']);
  });

  // v1-quirk (same bug): the snapshot's copy replaces the live link, so edits
  // made after the tidy (label, direction, sides) are reverted.
  it('a label, a direction and sides edited after the tidy go back to their old values', async () => {
    const run = await checkRestore(
      hx(),
      SIDED,
      'edited',
      ({ state }) => {
        const l1 = state.links[0] as Rec;
        l1.label = 'changed';
        l1.dir = 'none';
        l1.as = 'bottom';
      },
      { sentinel: false },
    );
    expect(run.linksAfter[0]).toMatchObject({ id: 'l1', label: 'one', dir: 'forward', as: 'left' });
  });

  it('a link deleted after the tidy stays deleted', async () => {
    const run = await checkRestore(
      hx(),
      SIDED,
      'deleted link',
      ({ state }) => {
        state.links.splice(1, 1);
      },
      { sentinel: false },
    );
    expect(ids(run.linksAfter)).toEqual(['l1', 'l3']);
  });

  it('every link deleted: none come back', async () => {
    const run = await checkRestore(
      hx(),
      SIDED,
      'all deleted',
      ({ state }) => {
        state.links.length = 0;
      },
      { sentinel: false },
    );
    expect(run.linksAfter).toEqual([]);
  });

  it('the links come back in the snapshot order, not the order they have now', async () => {
    const run = await checkRestore(
      hx(),
      SIDED,
      'reordered',
      ({ state }) => {
        state.links.reverse();
      },
      { sentinel: false },
    );
    expect(ids(run.linksAfter)).toEqual(['l1', 'l2', 'l3']);
  });

  it('a card deleted after the tidy: its links go (the app deletes them too), its position is still in the target', async () => {
    const run = await checkRestore(
      hx(),
      SIDED,
      'card deleted',
      ({ state }) => {
        state.cards = state.cards.filter((c) => c.id !== 'A');
        state.links = state.links.filter((l) => l.a !== 'A' && l.b !== 'A');
      },
      { sentinel: false },
    );
    expect(run.linksAfter).toEqual([]);
    expect(run.target.map(([id]) => id)).toContain('A');
  });

  it('a card deleted but its link left in the board: the link is dropped by the card check', async () => {
    const run = await checkRestore(
      hx(),
      SIDED,
      'card gone, link left',
      ({ state }) => {
        state.cards = state.cards.filter((c) => c.id !== 'B');
      },
      { sentinel: false },
    );
    expect(ids(run.linksAfter)).toEqual(['l2', 'l3']);
  });

  it('a card added after the tidy is not moved', async () => {
    const run = await checkRestore(
      hx(),
      SIDED,
      'card added',
      ({ state, v1 }) => {
        state.cards.push(v1({ id: 'N', x: 5, y: 6 }));
      },
      { sentinel: false },
    );
    expect(run.positionsAfter.at(-1)).toEqual({ id: 'N', x: 5, y: 6 });
    expect(run.target.map(([id]) => id)).not.toContain('N');
  });

  it('a link that now has the same id but other ends: the snapshot’s link replaces it', async () => {
    const run = await checkRestore(
      hx(),
      SIDED,
      'same id',
      ({ state }) => {
        const l = state.links[0] as Rec;
        l.a = 'E';
        l.b = 'F';
      },
      { sentinel: false },
    );
    expect(run.linksAfter[0]).toMatchObject({ id: 'l1', a: 'A', b: 'B' });
  });

  // v1-quirk (modules.md section 8, bug 2, board switch): the toast outlives a
  // board switch and tidyUndo is never reset, so Undo then works on the new board.
  it('another board whose links have other ids: every link is dropped, the new board loses all its links', async () => {
    const run = await checkRestore(
      hx(),
      SIDED,
      'other board',
      ({ state, v1 }) => {
        state.cards = v1([card('X', 0, 0), card('Y', 300, 0)]);
        state.links = v1([{ id: 'n1', a: 'X', b: 'Y', dir: 'forward' }]);
      },
      { sentinel: false },
    );
    expect(ids(run.linksBefore)).toEqual(['n1']);
    expect(run.linksAfter).toEqual([]);
    // none of the old card ids exist on this board, so no card moved.
    expect(run.positionsAfter).toEqual([
      { id: 'X', x: 0, y: 0 },
      { id: 'Y', x: 300, y: 0 },
    ]);
  });

  it('another board with the same card and link ids: the old links are brought back onto it', async () => {
    const run = await checkRestore(
      hx(),
      SIDED,
      'colliding ids',
      ({ state, v1 }) => {
        state.cards = v1([card('A', 0, 0), card('B', 300, 0), card('C', 600, 0)]);
        state.links = v1([
          { id: 'l2', a: 'B', b: 'C', dir: 'none' },
          { id: 'zz', a: 'A', b: 'C' },
        ]);
      },
      { sentinel: false },
    );
    // l1 and l3 have no live link with their id; only l2 does. l2 comes back with its old ends A -> C.
    expect(run.linksAfter).toEqual([
      expect.objectContaining({ id: 'l2', a: 'A', b: 'C', dir: 'both' }),
    ]);
  });

  it('all cards deleted: nothing comes back', async () => {
    const run = await checkRestore(
      hx(),
      SIDED,
      'no cards',
      ({ state }) => {
        state.cards = [];
        state.links = [];
      },
      { sentinel: false },
    );
    expect(run.linksAfter).toEqual([]);
    expect(run.positionsAfter).toEqual([]);
  });

  it('the new links of a measured board (cards with sizes) behave the same', async () => {
    await checkRestore(
      hx(),
      { ...SIX, sizes: Object.fromEntries(SIX.cards.map((c) => [c.id, { w: 264, h: 105 }])) },
      'measured',
      ({ state, v1 }) => {
        state.links.push(v1({ id: 'extra', a: 'E', b: 'F', dir: 'forward' }));
      },
    );
  });
});

describe('undoTidy: random changes', () => {
  /** Applies a random mix of the changes above. */
  function randomMutation(rng: Rng): Mutation {
    return ({ state, v1 }) => {
      const cardIds = state.cards.map((c) => c.id as string);
      if (rng.chance(0.3)) state.links = state.links.filter(() => rng.chance(0.7));
      if (rng.chance(0.4)) {
        for (let k = 0; k < 1 + rng.int(3); k++) {
          const a = rng.pick(cardIds);
          const b = rng.pick(cardIds);
          state.links.push(v1({ id: `new${k}`, a, b, dir: 'forward' }));
        }
      }
      if (rng.chance(0.4)) {
        for (const l of state.links) if (rng.chance(0.3)) l.label = 'edited';
      }
      if (rng.chance(0.3)) {
        const gone = new Set(cardIds.filter(() => rng.chance(0.3)));
        state.cards = state.cards.filter((c) => !gone.has(c.id as string));
        // The app deletes a card's links with it; sometimes the test leaves them.
        if (rng.chance(0.7))
          state.links = state.links.filter(
            (l) => !gone.has(l.a as string) && !gone.has(l.b as string),
          );
      }
      if (rng.chance(0.3))
        state.cards.push(v1({ id: `added${rng.int(3)}`, x: rng.int(500), y: rng.int(500) }));
      if (rng.chance(0.3)) state.links = rng.shuffle(state.links);
      if (rng.chance(0.15)) {
        // reuse a snapshot id for a link with other ends
        const l = state.links[0];
        if (l) l.b = rng.pick(cardIds);
      }
      if (rng.chance(0.1)) {
        state.cards = v1([
          { id: rng.pick(cardIds), x: 1, y: 2 },
          { id: 'other', x: 9, y: 9 },
        ]);
      }
    };
  }

  it(
    '150 seeded boards and changes',
    async () => {
      for (let seed = 0; seed < 150; seed++) {
        const rng = makeRng(20_000 + seed);
        const scene = genScene(rng, {
          cards: [2, 14],
          density: 0.9,
          cycle: 0.2,
          messy: 0.1,
          grid: 40,
          widths: true,
          fractions: true,
          measured: rng.chance(0.4),
        });
        // Every link gets sides, so v1's render (which fills missing sides in
        // the snapshot's own link objects) has nothing to add after the undo.
        const sides = ['top', 'right', 'bottom', 'left'] as const;
        scene.links.forEach((l) => {
          Object.assign(l, { as: rng.pick(sides), bs: rng.pick(sides) });
          if (rng.chance(0.4)) l.label = rng.chance(0.5) ? 'lbl' : undefined;
        });
        await checkRestore(hx(), scene, `restore seed ${seed}`, randomMutation(rng), {
          sentinel: false,
        });
      }
    },
    SLOW,
  );
});

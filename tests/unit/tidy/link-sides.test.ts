// layoutLinks against v1's tidyBoard. v1 writes `as`/`bs` on each link object
// from that link's own ends, so two links that share an id (clean() keeps
// them) can get different sides, or one can get sides while the other is not
// touched. An id-keyed Map (layoutBoard's `sides`) cannot say that; layoutLinks
// returns the sides per link, in link order, with null for an untouched link.
import { describe, expect, it } from 'vitest';
import { checkLinkSides } from './rig';
import { card, genScene, link, makeRng, useHarness } from './helpers';

const hx = useHarness();

const sidesOf = (run: { links: Record<string, unknown>[] }) =>
  run.links.map((l) => `${String(l.as)}`);

describe('layoutLinks: sides per link, not per id', () => {
  it('two links with one id between the same cards, opposite ways: right then left, not left twice', async () => {
    const { run, want } = await checkLinkSides(
      hx(),
      {
        cards: [card('a', 0, 0), card('b', 300, 0), card('c', 0, 400), card('d', 300, 400)],
        links: [link('L', 'a', 'b'), link('L', 'b', 'a'), link('M', 'c', 'd')],
      },
      'reviewer scene',
    );
    expect(sidesOf(run)).toEqual(['right', 'left', 'right']);
    expect(want[0]).toEqual({ as: 'right', bs: 'left' });
    expect(want[1]).toEqual({ as: 'left', bs: 'right' });
  });

  // tidyBoard skips a link whose ends are not both in an arranged group. Links
  // build the groups, so that happens only to a self-link on a loose card (a
  // link between two groups cannot exist: its ends would be one group).
  it('one copy of an id is re-sided and the other is a link v1 never touches', async () => {
    const { run, want } = await checkLinkSides(
      hx(),
      {
        cards: [card('a', 0, 0), card('b', 300, 0), card('z', 100, 400)],
        links: [link('L', 'a', 'b'), link('L', 'z', 'z')],
      },
      'touched and untouched',
    );
    expect(want).toEqual([{ as: 'right', bs: 'left' }, null]);
    expect(run.links[1]).toMatchObject({ as: 'keep-a', bs: 'keep-b' });
  });

  it('the untouched copy comes first', async () => {
    const { want } = await checkLinkSides(
      hx(),
      {
        cards: [card('a', 0, 0), card('b', 300, 0), card('z', 100, 400)],
        links: [link('L', 'z', 'z'), link('L', 'a', 'b')],
      },
      'untouched first',
    );
    expect(want).toEqual([null, { as: 'right', bs: 'left' }]);
  });

  it('a self-link copy on a group card is touched (bottom to top) and differs from its twin', async () => {
    const { want } = await checkLinkSides(
      hx(),
      {
        cards: [card('a', 0, 0), card('b', 300, 0), card('c', 0, 400), card('d', 300, 400)],
        links: [link('L', 'a', 'b'), link('M', 'c', 'd'), link('L', 'a', 'a')],
      },
      'self copy in a group',
    );
    expect(want[0]).toEqual({ as: 'right', bs: 'left' });
    expect(want[2]).toEqual({ as: 'bottom', bs: 'top' });
  });

  it('three links with one id: sides from each link’s own ends', async () => {
    await checkLinkSides(
      hx(),
      {
        cards: [card('a', 0, 0), card('b', 300, 0), card('c', 600, 0), card('z', 0, 500)],
        links: [link('L', 'a', 'b'), link('L', 'c', 'b'), link('L', 'z', 'z'), link('L', 'b', 'c')],
      },
      'three copies',
    );
  });

  it('distinct ids, a ring, loose self-links and an empty id agree with v1 too', async () => {
    await checkLinkSides(
      hx(),
      {
        cards: [card('p', 0, 0), card('q', 300, 0), card('r', 600, 0), card('s', 0, 500)],
        links: [
          link('', 'p', 'q'),
          link('l2', 'q', 'r'),
          link('l3', 'r', 'p'),
          link('l4', 's', 's'),
        ],
      },
      'distinct ids',
    );
  });

  it('a dangling link throws in both, before any side is written', async () => {
    const { run } = await checkLinkSides(
      hx(),
      {
        cards: [card('a', 0, 0), card('b', 300, 0)],
        links: [link('L', 'a', 'b'), link('L', 'a', 'gone')],
      },
      'dangling',
    );
    expect(run.threw).toBe('TypeError');
  });

  it('about 50 random boards with duplicate link ids', async () => {
    let shared = 0;
    let differing = 0;
    let mixed = 0;
    for (let seed = 0; seed < 50; seed++) {
      const rng = makeRng(13_000 + seed);
      const scene = genScene(rng, {
        cards: [3, 14],
        density: 1,
        cycle: 0.3,
        messy: 0.1,
        grid: 50,
        measured: seed % 2 === 0,
      });
      // Give 1 to 3 links the id of another link; add loose-card self-links and
      // a reversed copy under an existing id, so untouched copies occur too.
      const ids = scene.links.map((l) => l.id);
      for (let k = 0; k < 1 + rng.int(3) && scene.links.length; k++) {
        const victim = rng.pick(scene.links);
        victim.id = rng.pick(ids);
      }
      if (scene.links.length && rng.chance(0.6)) {
        const src = rng.pick(scene.links);
        scene.links.splice(rng.int(scene.links.length + 1), 0, {
          id: src.id,
          a: src.b,
          b: src.a,
        });
      }
      if (scene.links.length && rng.chance(0.7)) {
        // A card no link reaches stays loose, so its self-link is never re-sided.
        scene.cards.splice(rng.int(scene.cards.length + 1), 0, card('zz', rng.range(-300, 900), 0));
        scene.links.splice(rng.int(scene.links.length + 1), 0, {
          id: rng.pick(scene.links).id,
          a: 'zz',
          b: 'zz',
        });
      }
      const { run, want } = await checkLinkSides(hx(), scene, `duplicate link ids seed ${seed}`);
      if (run.threw) continue;
      const byId = new Map<string, string[]>();
      scene.links.forEach((l, i) => {
        const list = byId.get(l.id) ?? [];
        list.push(JSON.stringify(want[i]));
        byId.set(l.id, list);
      });
      for (const sides of byId.values()) {
        if (sides.length < 2) continue;
        shared++;
        const distinct = new Set(sides);
        if (distinct.size > 1) differing++;
        if (sides.includes('null') && sides.some((s) => s !== 'null')) mixed++;
      }
    }
    // The boards really exercise what an id-keyed Map cannot hold.
    expect(shared).toBeGreaterThan(20);
    expect(differing).toBeGreaterThan(10);
    expect(mixed).toBeGreaterThan(10);
  }, 300_000);
});

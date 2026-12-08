// layoutBoard against v1's real tidyBoard on hand-picked boards: each branch of
// the layout (the depth-first walk and its back edges, layering, components,
// barycentre sweeps, placement, loose rows, link sides) and each boundary
// (ties, empty and single boards, bad links, duplicate ids, odd sizes). The
// random boards are in layout-random.test.ts.
import { describe, expect, it } from 'vitest';
import { checkLayout } from './rig';
import { card, link, useHarness, type Scene } from './helpers';
import {
  chain,
  CROSSING,
  loose,
  RING3,
  ring,
  SIX,
  SIX_MEASURED,
  STACKED,
  TWELVE,
  TWELVE_MEASURED,
} from './scenes';
import { GC, GX, GY } from './subject';

const hx = useHarness();

const at = (run: { target: [string, { x: number; y: number }][] }, id: string) =>
  run.target.find(([k]) => k === id)?.[1] as { x: number; y: number };

describe('constants', () => {
  it('has v1 tidyBoard local gaps: 110 between columns, 40 between cards, 120 between groups', () => {
    expect([GX, GY, GC]).toEqual([110, 40, 120]);
  });

  it('v1 spaces two linked cards by the column width plus GX, and a second group by GC', async () => {
    // A -> B at the default size (264 x 90): B is one column (264 + GX) to the right.
    const one = await checkLayout(
      hx(),
      { cards: [card('a', 0, 0), card('b', 5, 5)], links: [link('l', 'a', 'b')] },
      'one pair',
    );
    expect(at(one, 'b').x - at(one, 'a').x).toBe(264 + GX);
    // Two pairs: the second group starts below the first, 90 (height) + GC.
    const two = await checkLayout(
      hx(),
      {
        cards: [card('a', 0, 0), card('b', 5, 5), card('c', 500, 0), card('d', 505, 5)],
        links: [link('l1', 'a', 'b'), link('l2', 'c', 'd')],
      },
      'two pairs',
    );
    expect(at(two, 'c').y - at(two, 'a').y).toBe(90 + GC);
    // Two loose cards are in one row, GX apart; a fourth would wrap.
    const row = await checkLayout(hx(), loose(2, 3), 'loose pair');
    expect(row.target).toHaveLength(2);
  });
});

describe('the e2e boards', () => {
  it('the 6 card board (D -> A -> B, C; two loose cards)', async () => {
    await checkLayout(hx(), SIX, 'six');
  });

  it('the 6 card board with the browser heights', async () => {
    await checkLayout(hx(), SIX_MEASURED, 'six measured');
  });

  it('the 12 card board: a cycle, two groups and five loose cards', async () => {
    await checkLayout(hx(), TWELVE, 'twelve');
    await checkLayout(hx(), TWELVE_MEASURED, 'twelve measured');
  });
});

describe('the walk: roots, cycles, back edges', () => {
  it('a ring has no root: the walk starts at the leftmost card and the closing link is a back edge', async () => {
    const run = await checkLayout(hx(), RING3, 'ring');
    // q (x 0) starts the walk: q -> r -> p, so the closing link p -> q is the back edge and runs leftwards.
    const sides = run.links.map((l) => `${l.id}:${l.as}/${l.bs}`);
    expect(sides).toEqual(['l1:left/right', 'l2:right/left', 'l3:right/left']);
  });

  it.each([2, 3, 4, 7, 12])('a ring of %i cards', async (n) => {
    await checkLayout(hx(), ring(n), `ring ${n}`);
  });

  it('two cards linked both ways: one link is a back edge', async () => {
    const run = await checkLayout(
      hx(),
      {
        cards: [card('a', 0, 0), card('b', 300, 0)],
        links: [link('l1', 'a', 'b'), link('l2', 'b', 'a')],
      },
      'both ways',
    );
    expect(run.links.map((l) => l.as)).toEqual(['right', 'left']);
  });

  it('a root that is not the leftmost card, and a card reached from two parents (a forward edge)', async () => {
    await checkLayout(
      hx(),
      {
        cards: [card('a', 0, 0), card('b', 300, 100), card('c', 600, 0), card('d', 900, 200)],
        // a -> b -> c -> d, plus the shortcut a -> d and the cross edge a -> c.
        links: [
          link('l1', 'a', 'b'),
          link('l2', 'b', 'c'),
          link('l3', 'c', 'd'),
          link('l4', 'a', 'd'),
          link('l5', 'a', 'c'),
        ],
      },
      'forward and cross edges',
    );
  });

  it('a link that points at an earlier (finished) branch is a cross edge', async () => {
    await checkLayout(
      hx(),
      {
        cards: [card('r1', 0, 0), card('r2', 0, 300), card('m', 400, 150), card('n', 400, 450)],
        links: [
          link('l1', 'r1', 'm'),
          link('l2', 'r2', 'm'),
          link('l3', 'r2', 'n'),
          link('l4', 'r1', 'n'),
        ],
      },
      'cross edge',
    );
  });

  it('a long chain: layers deepen with every step', async () => {
    const run = await checkLayout(hx(), chain(9), 'chain 9');
    const xs = run.target.map(([, p]) => p.x);
    expect(new Set(xs).size).toBe(9);
  });

  it('duplicate links and a reversed twin between the same cards', async () => {
    await checkLayout(
      hx(),
      {
        cards: [card('a', 0, 0), card('b', 200, 50), card('c', 400, 0)],
        links: [
          link('l1', 'a', 'b'),
          link('l2', 'a', 'b'),
          link('l3', 'b', 'a'),
          link('l4', 'b', 'c'),
          link('l5', 'c', 'b'),
        ],
      },
      'multi-edges',
    );
  });
});

describe('self-links and bad links', () => {
  it('a self-link on a card that has other links: bottom/top (the centre-y tie takes `<=`)', async () => {
    const run = await checkLayout(
      hx(),
      {
        cards: [card('a', 0, 0), card('b', 300, 0)],
        links: [link('l1', 'a', 'b'), link('s', 'b', 'b')],
      },
      'self-link in a group',
    );
    expect(run.links.find((l) => l.id === 's')).toMatchObject({ as: 'bottom', bs: 'top' });
  });

  it('a self-link on a loose card is not touched', async () => {
    const run = await checkLayout(
      hx(),
      {
        cards: [card('a', 0, 0), card('b', 300, 0), card('c', 100, 400)],
        links: [link('l1', 'a', 'b'), link('s', 'c', 'c')],
      },
      'loose self-link',
    );
    expect(run.links.find((l) => l.id === 's')).toMatchObject({ as: 'keep-a', bs: 'keep-b' });
  });

  it('a self-link is the only link: the card stays loose', async () => {
    await checkLayout(
      hx(),
      { cards: [card('a', 0, 0), card('b', 300, 100)], links: [link('s', 'a', 'a')] },
      'only a self-link',
    );
  });

  it('self-links on every card of a group', async () => {
    await checkLayout(
      hx(),
      {
        cards: [card('a', 0, 0), card('b', 300, 0), card('c', 600, 0)],
        links: [
          link('l1', 'a', 'b'),
          link('l2', 'b', 'c'),
          link('s1', 'a', 'a'),
          link('s2', 'c', 'c'),
        ],
      },
      'self-links in a group',
    );
  });

  // v1-quirk: a link to a missing card makes tidyBoard throw a TypeError
  // (`out.get(l.a).push`) before it changes anything, so nothing is arranged.
  it.each([
    ['b is missing', { a: 'a', b: 'gone' }],
    ['a is missing', { a: 'gone', b: 'b' }],
    ['both are missing', { a: 'gone', b: 'gone2' }],
    ['the ends are not strings', { a: undefined, b: null }],
  ])('a link whose end does not exist (%s) throws a TypeError', async (_name, ends) => {
    const scene = {
      cards: [card('a', 0, 0), card('b', 300, 0), card('c', 600, 0)],
      links: [link('ok', 'a', 'b'), link('bad', ends.a as string, ends.b as string)],
    };
    const run = await checkLayout(hx(), scene, 'dangling');
    expect(run.threw).toBe('TypeError');
    expect(run.undo).toBeNull();
  });

  it('a dangling link that comes after others throws as well', async () => {
    const run = await checkLayout(
      hx(),
      {
        cards: [card('a', 0, 0), card('b', 300, 0)],
        links: [link('l1', 'a', 'b'), link('l2', 'b', 'a'), link('l3', 'a', 'zz')],
      },
      'late dangling',
    );
    expect(run.threw).toBe('TypeError');
  });
});

describe('components and loose cards', () => {
  it('several groups stack top to bottom, GC apart, in the order of their leftmost card', async () => {
    await checkLayout(hx(), STACKED, 'stacked');
  });

  it('groups are ordered by their first card in position order, not by card order', async () => {
    const run = await checkLayout(
      hx(),
      {
        cards: [card('b1', 800, 0), card('b2', 900, 0), card('a1', 0, 400), card('a2', 100, 400)],
        links: [link('lb', 'b1', 'b2'), link('la', 'a1', 'a2')],
      },
      'group order',
    );
    expect(at(run, 'a1').y).toBeLessThan(at(run, 'b1').y);
  });

  it('groups of one are left for the rows below the groups', async () => {
    await checkLayout(
      hx(),
      {
        cards: [card('s1', 0, 0), card('a', 100, 100), card('b', 400, 100), card('s2', 800, 0)],
        links: [link('l', 'a', 'b')],
      },
      'groups then loose',
    );
  });

  it.each([2, 3, 4, 5, 6, 7, 9, 10, 11, 13, 17, 20, 25, 26, 30, 37, 50])(
    '%i loose cards wrap into rows of up to five',
    async (n) => {
      const run = await checkLayout(hx(), loose(n, n), `${n} loose`);
      if (n >= 26) expect(new Set(run.target.map(([, p]) => p.x)).size).toBeLessThanOrEqual(5 * 6);
    },
  );

  it.each([2, 5, 10, 26])(
    '%i loose cards with measured sizes (the row is as tall as its tallest)',
    async (n) => {
      await checkLayout(hx(), loose(n, 100 + n, true), `${n} loose measured`);
    },
  );

  it('loose cards that share a position keep their card order (stable sort)', async () => {
    await checkLayout(
      hx(),
      {
        cards: [card('p', 50, 50), card('q', 50, 50), card('r', 50, 50), card('s', 50, 50)],
        links: [],
      },
      'same spot',
    );
  });

  it('loose cards with the same x are ordered by y', async () => {
    await checkLayout(
      hx(),
      {
        cards: [card('p', 50, 90), card('q', 50, 10), card('r', 50, 50), card('s', 20, 500)],
        links: [],
      },
      'same x',
    );
  });
});

describe('barycentre sweeps, placement and ties', () => {
  it('the sweep reorders a column: y moves above x', async () => {
    const run = await checkLayout(hx(), CROSSING, 'crossing');
    // Before: x above y. After: the card linked from `a` (the upper one) is on top.
    expect(at(run, 'y').y).toBeLessThan(at(run, 'x').y);
  });

  it('the sweep keeps an order that is already crossing-free', async () => {
    const run = await checkLayout(
      hx(),
      {
        cards: [card('a', 0, 0), card('b', 0, 200), card('x', 500, 0), card('y', 500, 200)],
        links: [link('l1', 'a', 'x'), link('l2', 'b', 'y')],
      },
      'parallel',
    );
    expect(at(run, 'x').y).toBeLessThan(at(run, 'y').y);
  });

  it('a column in which two cards have the same y keeps the card order (sort tie)', async () => {
    await checkLayout(
      hx(),
      {
        cards: [card('r', 0, 0), card('c1', 500, 100), card('c2', 500, 100), card('c3', 500, 100)],
        links: [link('l1', 'r', 'c1'), link('l2', 'r', 'c2'), link('l3', 'r', 'c3')],
      },
      'column ties',
    );
  });

  it('two cards with equal barycentres keep their order (comparator tie)', async () => {
    await checkLayout(
      hx(),
      {
        cards: [card('p', 0, 0), card('q', 500, 0), card('r', 500, 100), card('s', 1000, 0)],
        links: [
          link('l1', 'p', 'q'),
          link('l2', 'p', 'r'),
          link('l3', 'q', 's'),
          link('l4', 'r', 's'),
        ],
      },
      'barycentre ties',
    );
  });

  it('a card with no outgoing link in a middle column (up() has no desired centre for it)', async () => {
    await checkLayout(
      hx(),
      {
        cards: [card('a', 0, 0), card('b', 400, 0), card('c', 800, 0), card('d', 400, 200)],
        links: [link('l1', 'a', 'b'), link('l2', 'b', 'c'), link('l3', 'a', 'd')],
      },
      'dead end',
    );
  });

  it('a long edge across several columns (neighbours in a far column)', async () => {
    await checkLayout(
      hx(),
      {
        cards: [
          card('a', 0, 0),
          card('b', 300, 0),
          card('c', 600, 0),
          card('d', 900, 0),
          card('e', 450, 300),
        ],
        links: [
          link('l1', 'a', 'b'),
          link('l2', 'b', 'c'),
          link('l3', 'c', 'd'),
          link('l4', 'a', 'd'),
          link('l5', 'a', 'e'),
        ],
      },
      'long edge',
    );
  });

  it('a tall card pushes its neighbours down (placement spacing)', async () => {
    const scene: Scene = {
      cards: [card('r', 0, 0), card('t1', 500, 0), card('t2', 500, 10), card('t3', 500, 20)],
      links: [link('l1', 'r', 't1'), link('l2', 'r', 't2'), link('l3', 'r', 't3')],
      sizes: {
        r: { w: 264, h: 105 },
        t1: { w: 264, h: 400 },
        t2: { w: 264, h: 50 },
        t3: { w: 264, h: 200.5 },
      },
    };
    await checkLayout(hx(), scene, 'tall cards');
  });

  it('many cards that all link to one: a wide fan-in and a wide fan-out', async () => {
    const leaves = Array.from({ length: 9 }, (_, i) => card(`f${i}`, 0, i * 25));
    await checkLayout(
      hx(),
      {
        cards: [...leaves, card('hub', 400, 100), card('out0', 800, 0), card('out1', 800, 40)],
        links: [
          ...leaves.map((l, i) => link(`in${i}`, l.id, 'hub')),
          link('o0', 'hub', 'out0'),
          link('o1', 'hub', 'out1'),
        ],
      },
      'fan',
    );
  });
});

describe('sizes and coordinates', () => {
  it('custom widths set the column width (c.w || 264)', async () => {
    const run = await checkLayout(
      hx(),
      {
        cards: [
          card('a', 0, 0, { w: 200 }),
          card('b', 300, 0, { w: 720 }),
          card('c', 600, 0, { w: 0 }),
          card('d', 900, 0, { w: 333.5 }),
          card('e', 1200, 0),
        ],
        links: [
          link('l1', 'a', 'b'),
          link('l2', 'b', 'c'),
          link('l3', 'c', 'd'),
          link('l4', 'd', 'e'),
        ],
      },
      'widths',
    );
    expect(at(run, 'b').x - at(run, 'a').x).toBe(200 + GX);
    expect(at(run, 'c').x - at(run, 'b').x).toBe(720 + GX);
    expect(at(run, 'd').x - at(run, 'c').x).toBe(264 + GX);
  });

  it('the widest card of a column sets that column\u2019s width', async () => {
    await checkLayout(
      hx(),
      {
        cards: [card('a', 0, 0), card('b', 0, 200, { w: 600 }), card('c', 500, 0)],
        links: [link('l1', 'a', 'c'), link('l2', 'b', 'c')],
      },
      'widest wins',
    );
  });

  it('custom widths on loose cards move the next card of the row', async () => {
    await checkLayout(
      hx(),
      {
        cards: [
          card('a', 0, 0, { w: 720 }),
          card('b', 10, 0, { w: 200 }),
          card('c', 20, 0),
          card('d', 30, 0),
        ],
        links: [],
      },
      'loose widths',
    );
  });

  it('negative, fractional and large coordinates round the way Math.round does', async () => {
    await checkLayout(
      hx(),
      {
        cards: [
          card('a', -1234.5, -0.4),
          card('b', 0.5, 0.5),
          card('c', 1e9 + 0.25, -1e9 - 0.5),
          card('d', -0.5, 2.5),
          card('e', 7.5, 7.5),
        ],
        links: [link('l1', 'a', 'b'), link('l2', 'b', 'c')],
      },
      'coordinates',
    );
  });

  it('origin at fractions: -0.4 rounds to -0 in the target (as v1 builds it)', async () => {
    const run = await checkLayout(
      hx(),
      { cards: [card('a', -0.4, -0.3), card('b', 0.1, 0.2)], links: [] },
      'minus zero',
    );
    expect(Object.is(at(run, 'a').x, -0)).toBe(true);
  });

  it('heights from the page: zero, fractional and very large', async () => {
    await checkLayout(
      hx(),
      {
        cards: [card('a', 0, 0), card('b', 300, 0), card('c', 300, 100), card('d', 600, 0)],
        links: [
          link('l1', 'a', 'b'),
          link('l2', 'a', 'c'),
          link('l3', 'b', 'd'),
          link('l4', 'c', 'd'),
        ],
        sizes: {
          a: { w: 264, h: 0 },
          b: { w: 264, h: 0.5 },
          c: { w: 150.25, h: 5000 },
          d: { w: 0, h: 33.3 },
        },
      },
      'odd heights',
    );
  });

  // The `<=` on centre-y is only ever tested for a self-link (two different cards
  // of a group are always in different columns), where both centres are the
  // same number, so the `else` (top/bottom) is reached only when the centre is NaN.
  it('a NaN height upstream makes the centre-y comparison false: a self-link gets top/bottom', async () => {
    const run = await checkLayout(
      hx(),
      {
        cards: [card('a', 0, 0), card('b', 300, 0)],
        links: [link('l1', 'a', 'b'), link('s', 'b', 'b')],
        sizes: { a: { w: 264, h: Number.NaN }, b: { w: 264, h: 90 } },
      },
      'nan height',
    );
    expect(run.links.find((l) => l.id === 's')).toMatchObject({ as: 'top', bs: 'bottom' });
  });
});

describe('degenerate boards', () => {
  // v1's tidyBoard returns before the layout when there are fewer than 2 cards.
  // The tests run v1's body anyway (its length guard is fooled once), to pin what
  // layoutBoard returns for them. See the open question in the handoff.
  it('no cards: nothing is placed', async () => {
    const run = await checkLayout(hx(), { cards: [], links: [] }, 'empty', { spoofCount: true });
    expect(run.target).toEqual([]);
  });

  it('one card: placed at its own position, rounded', async () => {
    const run = await checkLayout(hx(), { cards: [card('a', 5.4, 9.5)], links: [] }, 'one', {
      spoofCount: true,
    });
    expect(run.target).toEqual([['a', { x: 5, y: 10 }]]);
  });

  it('one card with a self-link', async () => {
    await checkLayout(
      hx(),
      { cards: [card('a', 5, 9)], links: [link('s', 'a', 'a')] },
      'one self',
      {
        spoofCount: true,
      },
    );
  });

  it('one card and a dangling link throws', async () => {
    await checkLayout(
      hx(),
      { cards: [card('a', 5, 9)], links: [link('s', 'a', 'x')] },
      'one dangling',
      {
        spoofCount: true,
      },
    );
  });

  it('two cards and nothing else', async () => {
    await checkLayout(hx(), { cards: [card('a', 5, 9), card('b', 6, 1)], links: [] }, 'two');
  });
});

describe('ids and duplicates', () => {
  it('ids that look like numbers, are empty or falsy (an object keyed by id would reorder them)', async () => {
    await checkLayout(
      hx(),
      {
        cards: [
          card('10', 0, 0),
          card('2', 300, 100),
          card('', 600, 0),
          card('0', 900, 50),
          card('1', 20, 700),
          card('-1', 400, 700),
        ],
        links: [link('3', '10', '2'), link('', '2', ''), link('0', '', '0')],
      },
      'numeric ids',
    );
  });

  it('ids that are property names of Object.prototype', async () => {
    await checkLayout(
      hx(),
      {
        cards: [
          card('__proto__', 0, 0),
          card('constructor', 300, 100),
          card('toString', 600, 0),
          card('hasOwnProperty', 900, 50),
          card('length', 20, 700),
        ],
        links: [
          link('l1', '__proto__', 'constructor'),
          link('l2', 'constructor', 'toString'),
          link('toString', 'toString', 'hasOwnProperty'),
        ],
      },
      'prototype names',
    );
  });

  // v1-quirk: the board format allows two cards with one id (clean() keeps both).
  // v1 reads a card's position with cardById, which finds the first, and keys
  // everything else by id, so both cards get the same target.
  it('two cards with the same id use the first one\u2019s position and share a target', async () => {
    const run = await checkLayout(
      hx(),
      {
        cards: [card('a', 400, 10), card('a', 0, 500), card('b', 100, 100), card('c', 700, 0)],
        links: [link('l1', 'a', 'b'), link('l2', 'b', 'c')],
      },
      'duplicate ids',
    );
    expect(run.final[0]).toEqual(run.final[1]);
  });

  it('duplicate ids with the first one leftmost and the second one the origin', async () => {
    await checkLayout(
      hx(),
      {
        cards: [card('a', 100, 100), card('a', -50, -50), card('b', 300, 0)],
        links: [link('l1', 'a', 'b')],
      },
      'duplicate ids 2',
    );
  });

  it('duplicate ids on loose cards', async () => {
    await checkLayout(
      hx(),
      {
        cards: [card('a', 100, 100), card('a', 0, 0), card('a', 50, 50), card('b', 3, 3)],
        links: [],
      },
      'duplicate loose',
    );
  });
});

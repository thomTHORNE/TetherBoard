// Hand-made boards, shared by the layout, snapshot and restore tests. Every one
// is a plain Scene (cards at x, y with an optional custom w; links by id).
// Without `sizes` v1 measures a card as `c.w || 264` by 90.
import { card, link, makeRng, type Scene, type SceneCard, type Size } from './helpers';

const sized = (
  cards: readonly SceneCard[],
  size: (c: SceneCard, i: number) => Size,
): Record<string, Size> => Object.fromEntries(cards.map((c, i) => [c.id, size(c, i)]));

/** The e2e board of tests/e2e/tidy.spec.ts: D -> A -> {B, C} plus two loose cards. */
export const SIX: Scene = {
  cards: [
    card('A', 600, 380),
    card('B', 100, 150),
    card('C', 880, 120),
    card('D', 320, 520),
    card('E', 980, 540),
    card('F', 60, 420),
  ],
  links: [link('l1', 'A', 'B'), link('l2', 'A', 'C'), link('l3', 'D', 'A')],
};

/** The same board with the heights the browser measured there (105 px, C 126). */
export const SIX_MEASURED: Scene = {
  ...SIX,
  sizes: sized(SIX.cards, (c) => ({ w: 264, h: c.id === 'C' ? 126 : 105 })),
};

/** The 12 card board of the e2e spec: a cycle, two linked groups and five loose cards. */
export const TWELVE: Scene = {
  cards: [
    card('X1', 100, 100),
    card('X2', 500, 120),
    card('X3', 300, 320),
    card('A1', 100, 500),
    card('A2', 100, 650),
    card('B1', 500, 480),
    card('B2', 500, 700),
    card('L1', 900, 100),
    card('L2', 950, 250),
    card('L3', 1000, 400),
    card('L4', 900, 550),
    card('L5', 1100, 650),
  ],
  links: [
    link('x12', 'X1', 'X2'),
    link('x23', 'X2', 'X3'),
    link('x31', 'X3', 'X1'),
    link('a1b2', 'A1', 'B2'),
    link('a2b1', 'A2', 'B1'),
  ],
};

export const TWELVE_MEASURED: Scene = {
  ...TWELVE,
  sizes: sized(TWELVE.cards, () => ({ w: 264, h: 105 })),
};

/** Two columns where the barycentre sweep swaps the lower column: a -> y and b -> x with x above y. */
export const CROSSING: Scene = {
  cards: [card('a', 0, 0), card('b', 0, 200), card('x', 500, 0), card('y', 500, 200)],
  links: [link('l1', 'a', 'y'), link('l2', 'b', 'x')],
};

/** A ring without a root: every card has an incoming link, so the walk starts from the position order. */
export const RING3: Scene = {
  cards: [card('p', 300, 0), card('q', 0, 100), card('r', 150, 250)],
  links: [link('l1', 'p', 'q'), link('l2', 'q', 'r'), link('l3', 'r', 'p')],
};

/** n cards in a ring, links i -> i+1 and the last back to the first. */
export const ring = (n: number): Scene => ({
  cards: Array.from({ length: n }, (_, i) => card(`r${i}`, (i * 137) % 900, (i * 71) % 500)),
  links: Array.from({ length: n }, (_, i) => link(`rl${i}`, `r${i}`, `r${(i + 1) % n}`)),
});

/** A chain c0 -> c1 -> ... with every second card pushed far to the right. */
export const chain = (n: number): Scene => ({
  cards: Array.from({ length: n }, (_, i) => card(`k${i}`, (i % 2) * 700 + i, i * 30)),
  links: Array.from({ length: n - 1 }, (_, i) => link(`kl${i}`, `k${i}`, `k${i + 1}`)),
});

/** n loose cards with varied positions and (custom) widths. */
export function loose(n: number, seed = 1, measured = false): Scene {
  const rng = makeRng(seed);
  const cards = Array.from({ length: n }, (_, i) => {
    const c = card(`o${i}`, rng.range(-300, 1500), rng.range(-200, 900));
    if (!measured && rng.chance(0.5)) c.w = rng.pick([200, 280, 333.5, 480, 720]);
    return c;
  });
  const scene: Scene = { cards, links: [] };
  if (measured)
    scene.sizes = sized(cards, () => ({ w: rng.range(180, 500), h: rng.range(60, 300) }));
  return scene;
}

/** Several linked groups of different heights and some loose cards: the groups stack, GC apart. */
export const STACKED: Scene = {
  cards: [
    card('g1a', 0, 0),
    card('g1b', 10, 300),
    card('g1c', 20, 600),
    card('g2a', 400, 50),
    card('g2b', 410, 90),
    card('g3a', 800, 700),
    card('g3b', 810, 20),
    card('g3c', 820, 400),
    card('g3d', 830, 800),
    card('z1', 1200, 10),
    card('z2', 1250, 500),
  ],
  links: [
    link('a1', 'g1a', 'g1b'),
    link('a2', 'g1a', 'g1c'),
    link('b1', 'g2a', 'g2b'),
    link('c1', 'g3a', 'g3b'),
    link('c2', 'g3a', 'g3c'),
    link('c3', 'g3a', 'g3d'),
    link('c4', 'g3b', 'g3d'),
  ],
  sizes: {
    g1a: { w: 264, h: 105 },
    g1b: { w: 300, h: 200 },
    g1c: { w: 264, h: 90 },
    g2a: { w: 264, h: 126 },
    g2b: { w: 480, h: 300 },
    g3a: { w: 264, h: 105 },
    g3b: { w: 264, h: 105 },
    g3c: { w: 720, h: 105 },
    g3d: { w: 264, h: 400 },
    z1: { w: 264, h: 105 },
    z2: { w: 264, h: 160 },
  },
};

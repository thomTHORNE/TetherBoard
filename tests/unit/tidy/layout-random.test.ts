// layoutBoard and tidySnapshot against v1's tidyBoard on seeded random boards.
// Fixed seeds, so a failure reproduces: the message names the seed. Families:
// plain (default 264 x 90 cards, custom widths, ties from a coarse grid),
// measured (stub card elements with random sizes), big, dense, cyclic,
// without links, sparse (mostly loose cards) and rings.
import { describe, it } from 'vitest';
import { checkLayout, checkSnapshot } from './rig';
import { genScene, makeRng, useHarness, type GenOptions, type Scene } from './helpers';
import { ring } from './scenes';

const hx = useHarness();
const SLOW = 300_000;

/** Runs `seeds` boards of one family: layout and snapshot against v1. */
function family(name: string, seeds: number, options: GenOptions, base = 1000): void {
  it(
    `${name}: ${seeds} boards`,
    async () => {
      for (let i = 0; i < seeds; i++) {
        const seed = base + i;
        const scene = genScene(makeRng(seed), options);
        const run = await checkLayout(hx(), scene, `${name} seed ${seed}`);
        if (!run.threw) checkSnapshot(run, `${name} seed ${seed}`);
      }
    },
    SLOW,
  );
}

describe('random boards against v1', () => {
  family('plain', 180, {
    cards: [2, 14],
    density: 0.8,
    cycle: 0.2,
    messy: 0.12,
    grid: 50,
    widths: true,
    fractions: true,
  });
  family(
    'measured',
    140,
    {
      cards: [2, 25],
      density: 1,
      cycle: 0.15,
      messy: 0.1,
      grid: 20,
      measured: true,
      fractions: true,
    },
    2000,
  );
  family(
    'big',
    12,
    { cards: [60, 150], density: 1.2, cycle: 0.1, messy: 0.08, grid: 25, measured: true },
    3000,
  );
  family(
    'big, plain sizes',
    8,
    { cards: [60, 150], density: 0.9, cycle: 0.1, grid: 10, widths: true },
    3100,
  );
  family(
    'dense',
    40,
    { cards: [5, 20], density: 4, cycle: 0.3, messy: 0.1, grid: 30, measured: true },
    4000,
  );
  family('cyclic', 60, { cards: [3, 16], density: 1.5, cycle: 0.6, grid: 40, widths: true }, 5000);
  family('no links', 40, { cards: [2, 40], density: 0, grid: 30, widths: true }, 6000);
  family(
    'sparse',
    60,
    { cards: [4, 40], density: 0.25, cycle: 0.2, messy: 0.05, grid: 60, measured: true },
    7000,
  );
  family(
    'tie-heavy (everything on a few spots)',
    60,
    { cards: [3, 18], density: 1, cycle: 0.2, grid: 1000 },
    8000,
  );

  it(
    'rings and rings with chords',
    async () => {
      for (let n = 2; n <= 24; n++) {
        const scene: Scene = ring(n);
        await checkLayout(hx(), scene, `ring ${n}`);
        const rng = makeRng(9000 + n);
        const chorded: Scene = {
          cards: scene.cards,
          links: [
            ...scene.links,
            ...Array.from({ length: Math.ceil(n / 2) }, (_, k) => ({
              id: `chord${k}`,
              a: `r${rng.int(n)}`,
              b: `r${rng.int(n)}`,
            })),
          ],
        };
        await checkLayout(hx(), chorded, `ring ${n} with chords`);
      }
    },
    SLOW,
  );

  it(
    'boards with a dangling link throw a TypeError in both',
    async () => {
      for (let seed = 0; seed < 30; seed++) {
        const rng = makeRng(10_000 + seed);
        const scene = genScene(rng, { cards: [2, 12], density: 0.8, cycle: 0.2, grid: 50 });
        const bad = rng.pick(['gone', 'c1x', '']);
        scene.links.splice(rng.int(scene.links.length + 1), 0, {
          id: 'bad',
          a: rng.chance(0.5) ? 'c1' : bad,
          b: bad,
        });
        await checkLayout(hx(), scene, `dangling seed ${seed}`);
      }
    },
    SLOW,
  );

  it(
    'boards with duplicate card ids',
    async () => {
      for (let seed = 0; seed < 40; seed++) {
        const rng = makeRng(11_000 + seed);
        const scene = genScene(rng, {
          cards: [3, 12],
          density: 0.8,
          cycle: 0.2,
          grid: 50,
          measured: true,
        });
        // Copy 1 to 3 cards under another card's id, at their own position.
        for (let k = 0; k < 1 + rng.int(3); k++) {
          const source = rng.pick(scene.cards);
          scene.cards.splice(rng.int(scene.cards.length + 1), 0, {
            id: source.id,
            x: rng.range(-200, 600),
            y: rng.range(-200, 600),
          });
        }
        await checkLayout(hx(), scene, `duplicate ids seed ${seed}`);
      }
    },
    SLOW,
  );

  it(
    'boards with fewer than two cards (v1\u2019s body, run past its guard)',
    async () => {
      for (let seed = 0; seed < 20; seed++) {
        const rng = makeRng(12_000 + seed);
        const cards = rng.chance(0.3)
          ? []
          : [
              {
                id: 'only',
                x: rng.range(-500, 500) + rng.next(),
                y: rng.range(-500, 500) + rng.next(),
              },
            ];
        const links = cards.length && rng.chance(0.5) ? [{ id: 's', a: 'only', b: 'only' }] : [];
        await checkLayout(hx(), { cards, links }, `small seed ${seed}`, { spoofCount: true });
      }
    },
    SLOW,
  );
});

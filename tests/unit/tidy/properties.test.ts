// What the layout promises, stated as intent and run on the new module alone,
// on seeded random boards (the differential tests pin the exact numbers).
// Every property here also holds for v1: the same boards are in the
// differential families, where layoutBoard equals v1's tidyBoard.
import { describe, expect, it } from 'vitest';
import { deepFreeze, genScene, makeRng, shape, type Scene, type Size } from './helpers';
import { GX, GY, layoutBoard } from './subject';

type Dims = Map<string, Size>;
type Args = Parameters<typeof layoutBoard>;

/** What v1's rectOf says for a card without an element: `c.w || 264` by 90. */
function dimsOf(scene: Scene): Dims {
  const dims: Dims = new Map();
  for (const c of scene.cards) {
    if (dims.has(c.id)) continue;
    dims.set(c.id, scene.sizes?.[c.id] ?? { w: c.w || 264, h: 90 });
  }
  return dims;
}

function layout(scene: Scene) {
  return layoutBoard(
    deepFreeze(structuredClone(scene.cards)) as Args[0],
    deepFreeze(structuredClone(scene.links)) as Args[1],
    dimsOf(scene) as Args[2],
  );
}

const boards = (n: number, base: number, measured: boolean): Scene[] =>
  Array.from({ length: n }, (_, i) =>
    genScene(makeRng(base + i), {
      cards: [2, 24],
      density: 1,
      cycle: 0.25,
      messy: 0.1,
      grid: 40,
      widths: !measured,
      measured,
    }),
  );

const ALL = [...boards(80, 100, false), ...boards(80, 200, true)];

describe('layoutBoard properties', () => {
  it('places every card exactly once, on whole pixels', () => {
    ALL.forEach((scene, i) => {
      const { target } = layout(scene);
      expect([...target.keys()].sort(), `board ${i}`).toEqual(scene.cards.map((c) => c.id).sort());
      for (const [id, p] of target) {
        expect(Number.isInteger(p.x) && Number.isInteger(p.y), `board ${i}: ${id}`).toBe(true);
      }
    });
  });

  it('is deterministic: the same board gives the same layout, entry order included', () => {
    ALL.forEach((scene, i) => {
      expect(shape(layout(scene)), `board ${i}`).toBe(shape(layout(scene)));
    });
  });

  it('does not change what it is given', () => {
    ALL.forEach((scene, i) => {
      const cards = deepFreeze(structuredClone(scene.cards));
      const links = deepFreeze(structuredClone(scene.links));
      const dims = dimsOf(scene);
      const before = shape([cards, links, dims]);
      layoutBoard(cards as Args[0], links as Args[1], dims as Args[2]);
      expect(shape([cards, links, dims]), `board ${i}`).toBe(before);
    });
  });

  it('never lets two cards overlap, and leaves at least GY - 1 between cards of a column', () => {
    ALL.forEach((scene, i) => {
      const { target } = layout(scene);
      const dims = dimsOf(scene);
      const rects = [...target].map(([id, p]) => {
        const d = dims.get(id) as Size;
        return { id, x: p.x, y: p.y, w: d.w, h: d.h };
      });
      for (let a = 0; a < rects.length; a++) {
        for (let b = a + 1; b < rects.length; b++) {
          const p = rects[a] as (typeof rects)[number];
          const q = rects[b] as (typeof rects)[number];
          const apartX = p.x + p.w <= q.x || q.x + q.w <= p.x;
          const apartY = p.y + p.h <= q.y || q.y + q.h <= p.y;
          expect(apartX || apartY, `board ${i}: ${p.id} and ${q.id} overlap`).toBe(true);
          if (p.x === q.x) {
            const gap = p.y < q.y ? q.y - (p.y + p.h) : p.y - (q.y + q.h);
            expect(gap, `board ${i}: ${p.id} and ${q.id} in one column`).toBeGreaterThanOrEqual(
              GY - 1,
            );
          }
        }
      }
    });
  });

  it('gives a link between two different cards opposite sides that face along its columns', () => {
    const OPPOSITE: Record<string, string> = {
      left: 'right',
      right: 'left',
      top: 'bottom',
      bottom: 'top',
    };
    ALL.forEach((scene, i) => {
      const { target, sides } = layout(scene);
      const ends = new Map(scene.links.map((l) => [l.id, l]));
      for (const [id, s] of sides) {
        expect(OPPOSITE[s.as], `board ${i}: ${id}`).toBe(s.bs);
        const l = ends.get(id) as { a: string; b: string };
        const a = target.get(l.a) as { x: number; y: number };
        const b = target.get(l.b) as { x: number; y: number };
        if (l.a === l.b) {
          expect([s.as, s.bs], `board ${i}: self-link ${id}`).toEqual(['bottom', 'top']);
        } else if (s.as === 'right') {
          expect(a.x, `board ${i}: ${id} runs rightwards`).toBeLessThan(b.x);
        } else {
          expect(s.as, `board ${i}: ${id}`).toBe('left');
          expect(a.x, `board ${i}: ${id} runs leftwards`).toBeGreaterThan(b.x);
        }
      }
    });
  });

  it('gives sides to every link between cards of one group, and to no link of a loose card', () => {
    ALL.forEach((scene, i) => {
      const { target, sides } = layout(scene);
      const touched = new Set<string>();
      for (const l of scene.links) {
        if (l.a === l.b) continue;
        touched.add(l.a);
        touched.add(l.b);
      }
      for (const l of scene.links) {
        if (l.a !== l.b) expect(sides.has(l.id), `board ${i}: ${l.id}`).toBe(true);
        else if (!touched.has(l.a))
          expect(sides.has(l.id), `board ${i}: loose ${l.id}`).toBe(false);
      }
      expect(target.size).toBe(scene.cards.length);
    });
  });

  it('with no links every card is loose: rows of at most five, GX between cards', () => {
    for (let seed = 0; seed < 40; seed++) {
      const scene = genScene(makeRng(300 + seed), {
        cards: [2, 40],
        density: 0,
        grid: 30,
        widths: true,
      });
      const { target, sides } = layout(scene);
      expect(sides.size).toBe(0);
      const rows = new Map<number, { x: number; w: number }[]>();
      const dims = dimsOf(scene);
      for (const [id, p] of target) {
        const row = rows.get(p.y) ?? [];
        row.push({ x: p.x, w: (dims.get(id) as Size).w });
        rows.set(p.y, row);
      }
      for (const row of rows.values()) {
        expect(row.length).toBeLessThanOrEqual(5);
        row.sort((p, q) => p.x - q.x);
        for (let k = 1; k < row.length; k++) {
          const prev = row[k - 1] as { x: number; w: number };
          expect(Math.abs((row[k] as { x: number }).x - prev.x - prev.w - GX)).toBeLessThanOrEqual(
            1,
          );
        }
      }
    }
  });

  it('does not depend on the ids: renaming every card and link gives the same positions', () => {
    ALL.forEach((scene, i) => {
      const names = new Map(scene.cards.map((c, k) => [c.id, String(1000 - k * 7)]));
      const renamed: Scene = {
        cards: scene.cards.map((c) => ({ ...c, id: names.get(c.id) as string })),
        links: scene.links.map((l) => ({
          ...l,
          id: `L${l.id}`,
          a: names.get(l.a) as string,
          b: names.get(l.b) as string,
        })),
      };
      if (scene.sizes) {
        renamed.sizes = Object.fromEntries(
          Object.entries(scene.sizes).map(([k, v]) => [names.get(k) as string, v]),
        );
      }
      const a = layout(scene);
      const b = layout(renamed);
      expect(shape([...b.target].map(([k, v]) => [Number(k), v])), `board ${i}`).toBe(
        shape([...a.target].map(([k, v]) => [Number(names.get(k)), v])),
      );
    });
  });

  it('moving every card by a whole number of pixels moves the layout by the same amount', () => {
    for (let seed = 0; seed < 60; seed++) {
      const rng = makeRng(400 + seed);
      const scene = genScene(rng, {
        cards: [2, 20],
        density: 1,
        cycle: 0.2,
        grid: 30,
        measured: rng.chance(0.5),
      });
      const dx = rng.range(-500, 500);
      const dy = rng.range(-500, 500);
      const moved: Scene = {
        ...scene,
        cards: scene.cards.map((c) => ({ ...c, x: c.x + dx, y: c.y + dy })),
      };
      const a = layout(scene);
      const b = layout(moved);
      // `+ 0` folds -0 into 0: Math.round(-0.4) is -0, and -0 + 0 is 0.
      const plain = (m: Map<string, { x: number; y: number }>) =>
        [...m].map(([k, p]) => [k, { x: p.x + 0, y: p.y + 0 }]);
      expect(shape(plain(b.target)), `seed ${seed}`).toBe(
        shape([...a.target].map(([k, p]) => [k, { x: p.x + dx + 0, y: p.y + dy + 0 }])),
      );
      expect(shape(b.sides), `seed ${seed}`).toBe(shape(a.sides));
    }
  });
});

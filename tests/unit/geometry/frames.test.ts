// FRAME_PAD, FRAME_TOP, frameRect and frameAt against v1.
//
// v1 setup (modules.md §3.2): v1's frameRect reads `state.cards`, `cardEls`
// (through rectOf) and `dropStart`; frameAt reads `state.frames`. Each test
// installs a scene into the oracle and gives the new module the same rectOf,
// a hasCard function, and `dropStart.get(frame.id)` as `startRect`.
import { describe, expect, it } from 'vitest';
import type { Frame, Rect } from '../../../src/schema/types';
import { FRAME_PAD, FRAME_TOP, frameAt, frameRect } from './subject';
import {
  expectSame,
  frame,
  genNum,
  genScene,
  installScene,
  makeRng,
  plainScene,
  shape,
  useV1,
  type Rng,
  type Scene,
  type SceneFrame,
} from './helpers';

const v1 = useV1();

type DropStart = Map<string, Rect> | null;
type Excl = ReadonlySet<string> | null | undefined;

/** The new module's frameRect, called the way the canvas wrapper must call it. */
function newRect(scene: Scene, fr: SceneFrame, exclude: Excl, dropStart: DropStart): Rect {
  const { rectOf, hasCard } = installScene(v1(), scene);
  return frameRect(fr as Frame, rectOf, hasCard, exclude, dropStart?.get(fr.id));
}

/** Both sides on the same inputs. Returns { mine, theirs }; they are compared here. */
function compareRect(
  scene: Scene,
  fr: SceneFrame,
  exclude: Excl = undefined,
  dropStart: DropStart = null,
  label?: string,
): { mine: Rect; theirs: Rect } {
  const { rectOf, hasCard } = installScene(v1(), scene);
  v1().set('dropStart', dropStart);
  const mine = frameRect(fr as Frame, rectOf, hasCard, exclude, dropStart?.get(fr.id));
  const theirs = v1().fn.frameRect(fr, exclude) as Rect;
  expectSame(mine, theirs, label);
  return { mine, theirs };
}

const CARDS = [
  { id: 'a', x: 100, y: 100 }, // 264 x 90
  { id: 'b', x: 500, y: 300 },
  { id: 'c', x: 19.6, y: 0.4 }, // x - 20 and y - 20 round to -0 and -20
];

describe('constants', () => {
  it('FRAME_PAD and FRAME_TOP are v1 FRAME_PAD and FRAME_TOP (20 and 20)', () => {
    expect(FRAME_PAD).toBe(v1().get('FRAME_PAD'));
    expect(FRAME_TOP).toBe(v1().get('FRAME_TOP'));
    expect([FRAME_PAD, FRAME_TOP]).toEqual([20, 20]);
  });
});

describe('frameRect', () => {
  it('wraps its cards: padded 20 on every side, 20 more on top, rounded', () => {
    const scene = plainScene(CARDS);
    const { mine } = compareRect(scene, frame('f', ['a', 'b']));
    // x1 100, y1 100, x2 500 + 264, y2 300 + 90
    expect(mine).toEqual({ x: 80, y: 80, w: 704, h: 330 });
    expect(Object.keys(mine)).toEqual(['x', 'y', 'w', 'h']);
  });

  it('a single card', () => {
    const { mine } = compareRect(plainScene(CARDS), frame('f', ['a']));
    expect(mine).toEqual({ x: 80, y: 80, w: 304, h: 130 });
  });

  it('rounds like Math.round: halves go up, small negatives become -0', () => {
    const scene = plainScene([
      { id: 'h', x: 10.5, y: 0.5 }, // x - 20 = -9.5 -> -9, y - 20 = -19.5 -> -19
      { id: 'n', x: 19.6, y: 19.6 }, // -0.4 -> -0
      { id: 'e', x: 12.5, y: -2.5, w: 100.5 },
    ]);
    const h = compareRect(scene, frame('f', ['h'])).mine;
    expect([h.x, h.y]).toEqual([-9, -19]);
    const n = compareRect(scene, frame('f', ['n'])).mine;
    expect(Object.is(n.x, -0)).toBe(true);
    expect(Object.is(n.y, -0)).toBe(true);
    compareRect(scene, frame('f', ['e']));
    compareRect(scene, frame('f', ['h', 'n', 'e']));
  });

  it('ignores the frame own geometry and member order, and counts a repeated card once', () => {
    const scene = plainScene(CARDS);
    const a = compareRect(scene, frame('f', ['a', 'b'])).mine;
    const b = compareRect(scene, frame('f', ['b', 'a', 'a'], { x: -9, y: -9, w: 1, h: 1 })).mine;
    expect(b).toEqual(a);
  });

  it('skips members that are not cards', () => {
    const scene = plainScene(CARDS);
    const withGhost = compareRect(scene, frame('f', ['a', 'ghost', 'zz'])).mine;
    expect(withGhost).toEqual(compareRect(scene, frame('f', ['a'])).mine);
  });

  it('measures through the rectOf it is given (an element size wins over the width field)', () => {
    const scene: Scene = {
      cards: [
        { id: 'a', x: 0, y: 0, w: 999 },
        { id: 'b', x: 400, y: 0 },
      ],
      els: new Map([['a', { width: 100, height: 50, box: null }]]),
      frames: [],
    };
    const { mine } = compareRect(scene, frame('f', ['a', 'b']));
    expect(mine).toEqual({ x: -20, y: -20, w: Math.round(664 + 40), h: 130 });
  });

  describe('a frame with no cards left (none, all unknown, or all excluded)', () => {
    const own = { x: 7, y: 8, w: 9, h: 10 };

    it('is its own geometry, as a new object with keys x, y, w, h', () => {
      for (const members of [[], ['ghost'], ['ghost', 'gone']]) {
        const fr = frame('f', members, own);
        const { mine, theirs } = compareRect(plainScene(CARDS), fr);
        expect(mine).toEqual(own);
        expect(mine).not.toBe(fr);
        expect(Object.keys(mine)).toEqual(['x', 'y', 'w', 'h']);
        expect(theirs).toEqual(own);
      }
    });

    it('with every member excluded and no drag: the frame own geometry', () => {
      const fr = frame('f', ['a', 'b'], own);
      const { mine } = compareRect(plainScene(CARDS), fr, new Set(['a', 'b']));
      expect(mine).toEqual(own);
    });

    it('with exclude and a start rectangle for this frame: the very start rectangle (identity)', () => {
      const start = { x: 1, y: 2, w: 3, h: 4 };
      const fr = frame('f', ['a', 'b'], own);
      const drop = new Map([['f', start]]);
      const { mine, theirs } = compareRect(plainScene(CARDS), fr, new Set(['a', 'b']), drop);
      expect(mine).toBe(start);
      expect(theirs).toBe(start);
    });

    it('an empty exclude set still counts as "exclude given" (a Set is truthy)', () => {
      const start = { x: 1, y: 2, w: 3, h: 4 };
      const fr = frame('f', [], own);
      const { mine, theirs } = compareRect(
        plainScene(CARDS),
        fr,
        new Set(),
        new Map([['f', start]]),
      );
      expect(mine).toBe(start);
      expect(theirs).toBe(start);
    });

    it('without exclude the start rectangle is ignored', () => {
      const start = { x: 1, y: 2, w: 3, h: 4 };
      const fr = frame('f', [], own);
      for (const exclude of [undefined, null]) {
        const { mine, theirs } = compareRect(
          plainScene(CARDS),
          fr,
          exclude,
          new Map([['f', start]]),
        );
        expect(mine).toEqual(own);
        expect(theirs).toEqual(own);
        expect(mine).not.toBe(start);
      }
    });

    it('with exclude but no start rectangle for this frame (other frame, none, or falsy): own geometry', () => {
      const fr = frame('f', ['a'], own);
      const ex = new Set(['a']);
      const other = new Map([['g', { x: 1, y: 2, w: 3, h: 4 }]]);
      expect(compareRect(plainScene(CARDS), fr, ex, other).mine).toEqual(own);
      expect(compareRect(plainScene(CARDS), fr, ex, null).mine).toEqual(own);
      // a falsy entry is no start rectangle
      const nullEntry = new Map([['f', null as unknown as Rect]]);
      expect(compareRect(plainScene(CARDS), fr, ex, nullEntry).mine).toEqual(own);
    });

    it('the start rectangle is only used when no card remains', () => {
      const start = { x: 1, y: 2, w: 3, h: 4 };
      const fr = frame('f', ['a', 'b'], own);
      const { mine } = compareRect(plainScene(CARDS), fr, new Set(['b']), new Map([['f', start]]));
      expect(mine).toEqual({ x: 80, y: 80, w: 304, h: 130 }); // computed from 'a' alone
      expect(mine).not.toBe(start);
    });
  });

  it('exclude removes only the named cards', () => {
    const scene = plainScene(CARDS);
    const fr = frame('f', ['a', 'b']);
    const { mine } = compareRect(scene, fr, new Set(['a']));
    expect(mine).toEqual({ x: 480, y: 280, w: 304, h: 130 });
    compareRect(scene, fr, new Set(['zz'])); // excluding a stranger changes nothing
    expect(newRect(scene, fr, new Set(['zz']), null)).toEqual(newRect(scene, fr, null, null));
  });

  it('does not change the frame or the exclude set', () => {
    const scene = plainScene(CARDS);
    const fr = frame('f', ['a', 'b']);
    const ex = new Set(['a']);
    const before = shape([fr, [...ex]]);
    newRect(scene, fr, ex, new Map([['f', { x: 0, y: 0, w: 0, h: 0 }]]));
    expect(shape([fr, [...ex]])).toBe(before);
  });

  it('matches v1 on awkward numbers (zero and negative sizes, huge and fractional coordinates)', () => {
    const scene: Scene = {
      cards: [
        { id: 'a', x: 0.1, y: 0.2 },
        { id: 'b', x: 1e21, y: -1e21, w: 3 },
        { id: 'c', x: -1e15, y: 1e15 },
        { id: 'd', x: NaN, y: 0 },
        { id: 'e', x: Infinity, y: 0 },
      ],
      els: new Map([
        ['a', { width: 0, height: 0, box: null }],
        ['c', { width: -50, height: -10, box: null }],
      ]),
      frames: [],
    };
    for (const members of [['a'], ['b'], ['c'], ['d'], ['e'], ['a', 'b'], ['a', 'c'], ['c', 'e']]) {
      compareRect(scene, frame('f', members), null, null, members.join());
    }
  });

  it('matches v1 on 800 generated scenes, frames, excludes and drag starts', () => {
    const r = makeRng(0xf4a3e);
    const seen = { computed: 0, plain: 0, start: 0 };
    for (let i = 0; i < 800; i++) {
      const scene = genScene(r);
      if (!scene.frames.length) scene.frames.push(randomFrame(r, scene));
      const fr = r.pick(scene.frames);
      const exclude = randomExclude(r, scene);
      const drop = randomDrop(r, scene);
      const { mine } = compareRect(scene, fr, exclude, drop, `case ${i}`);
      if (exclude && drop?.get(fr.id) === mine) seen.start++;
      else if (shape(mine) === shape({ x: fr.x, y: fr.y, w: fr.w, h: fr.h })) seen.plain++;
      else seen.computed++;
    }
    expect(seen.computed).toBeGreaterThan(300);
    expect(seen.plain).toBeGreaterThan(40);
    expect(seen.start).toBeGreaterThan(10);
  });
});

function randomFrame(r: Rng, scene: Scene): SceneFrame {
  const ids = [...scene.cards.map((c) => c.id), 'ghost'];
  return frame(
    'f9',
    Array.from({ length: r.int(4) }, () => r.pick(ids)),
    { x: genNum(r), y: genNum(r), w: genNum(r), h: genNum(r) },
  );
}

function randomExclude(r: Rng, scene: Scene): Excl {
  const roll = r.next();
  if (roll < 0.4) return r.chance(0.5) ? undefined : null;
  const ids = [...scene.cards.map((c) => c.id), 'ghost'];
  return new Set(Array.from({ length: r.int(4) }, () => r.pick(ids)));
}

function randomDrop(r: Rng, scene: Scene): DropStart {
  if (r.chance(0.35)) return null;
  const m = new Map<string, Rect>();
  for (const f of scene.frames)
    if (r.chance(0.6)) m.set(f.id, { x: genNum(r), y: genNum(r), w: genNum(r), h: genNum(r) });
  return m;
}

describe('frameAt', () => {
  // Frames without cards use their own geometry, which keeps the layout under
  // the test's control.
  const OUTER = frame('outer', [], { x: 0, y: 0, w: 1000, h: 1000 });
  const INNER = frame('inner', [], { x: 100, y: 100, w: 200, h: 200 });
  const TWIN = frame('twin', [], { x: 100, y: 100, w: 200, h: 200 });

  /** Both sides on the same frames. Returns the frame found (checked to be the same one). */
  function compareAt(
    scene: Scene,
    px: number,
    py: number,
    exclude: Excl = undefined,
    drop: DropStart = null,
    label?: string,
  ): SceneFrame | null {
    const { rectOf, hasCard } = installScene(v1(), scene);
    v1().set('dropStart', drop);
    const mine = frameAt(scene.frames as Frame[], px, py, (fr: Frame) =>
      frameRect(fr, rectOf, hasCard, exclude, drop?.get(fr.id)),
    ) as SceneFrame | null;
    const theirs = v1().fn.frameAt(px, py, exclude) as SceneFrame | null;
    expect(mine === theirs, `${label ?? ''} new ${mine?.id}, v1 ${theirs?.id}`).toBe(true);
    return mine;
  }

  const frames = (...fs: SceneFrame[]): Scene => plainScene(CARDS, fs);

  it('the smallest frame that contains the point wins, whatever the list order', () => {
    expect(compareAt(frames(OUTER, INNER), 150, 150)?.id).toBe('inner');
    expect(compareAt(frames(INNER, OUTER), 150, 150)?.id).toBe('inner');
    expect(compareAt(frames(OUTER, INNER), 500, 500)?.id).toBe('outer');
  });

  it('equal areas: the first in the list wins (strict <)', () => {
    expect(compareAt(frames(INNER, TWIN), 150, 150)?.id).toBe('inner');
    expect(compareAt(frames(TWIN, INNER), 150, 150)?.id).toBe('twin');
    // same area, different place: only the one holding the point counts
    const side = frame('side', [], { x: 1000, y: 0, w: 200, h: 200 });
    expect(compareAt(frames(INNER, side), 1100, 100)?.id).toBe('side');
  });

  it('a point on the border is inside; a hair outside is not', () => {
    for (const [px, py, want] of [
      [100, 100, 'inner'],
      [300, 300, 'inner'],
      [100, 300, 'inner'],
      [300, 100, 'inner'],
      [99.99999999999999, 150, 'outer'],
      [300.00000000000006, 150, 'outer'],
      [150, 99.99999999999999, 'outer'],
      [150, 300.00000000000006, 'outer'],
      [0, 0, 'outer'],
      [1000, 1000, 'outer'],
      [1000.0000000000001, 1000, null],
      [-0.1, 5, null],
    ] as const) {
      const got = compareAt(frames(OUTER, INNER), px, py, undefined, null, `${px},${py}`);
      expect(got?.id ?? null).toBe(want);
    }
  });

  it('no frames, or no frame under the point: null', () => {
    expect(compareAt(frames(), 0, 0)).toBeNull();
    expect(compareAt(frames(INNER), 0, 0)).toBeNull();
    expect(compareAt(frames(INNER), NaN, 150)).toBeNull();
  });

  it('a frame of zero area can still be hit exactly, and then beats bigger frames', () => {
    const dot = frame('dot', [], { x: 150, y: 150, w: 0, h: 0 });
    expect(compareAt(frames(OUTER, INNER, dot), 150, 150)?.id).toBe('dot');
    expect(compareAt(frames(OUTER, INNER, dot), 151, 150)?.id).toBe('inner');
    const line = frame('line', [], { x: 0, y: 5, w: 100, h: 0 });
    expect(compareAt(frames(OUTER, line), 50, 5)?.id).toBe('line');
  });

  it('frames with negative or NaN geometry never match', () => {
    const neg = frame('neg', [], { x: 0, y: 0, w: -100, h: -100 });
    const bad = frame('bad', [], { x: 0, y: 0, w: NaN, h: 100 });
    const inf = frame('inf', [], { x: 0, y: 0, w: Infinity, h: 100 });
    expect(compareAt(frames(neg, bad), -50, -50)).toBeNull();
    expect(compareAt(frames(neg, bad), 0, 0)).toBeNull();
    // Infinity * 100 = Infinity is not < Infinity (the start area), so it never wins.
    expect(compareAt(frames(inf), 5, 5)).toBeNull();
    expect(compareAt(frames(inf, INNER), 150, 150)?.id).toBe('inner');
  });

  it('a frame is sized by its cards, not by its stored geometry', () => {
    const wrapper = frame('wrap', ['a', 'b'], { x: 5000, y: 5000, w: 1, h: 1 });
    // wraps x 80..784, y 80..410
    expect(compareAt(frames(wrapper), 400, 200)?.id).toBe('wrap');
    expect(compareAt(frames(wrapper), 5000, 5000)).toBeNull();
    const inner = frame('in', ['a'], { x: 0, y: 0, w: 1, h: 1 }); // x 80..384, y 80..210
    expect(compareAt(frames(wrapper, inner), 200, 150)?.id).toBe('in');
    expect(compareAt(frames(inner, wrapper), 600, 350)?.id).toBe('wrap');
  });

  it('exclude and the drag start rectangle apply to every frame', () => {
    const wrapper = frame('wrap', ['a', 'b'], { x: 5000, y: 5000, w: 1, h: 1 });
    const start = { x: 0, y: 0, w: 50, h: 50 };
    const ex = new Set(['a', 'b']);
    // all members excluded: the start rectangle stands in for the frame
    expect(compareAt(frames(wrapper), 25, 25, ex, new Map([['wrap', start]]))?.id).toBe('wrap');
    expect(compareAt(frames(wrapper), 400, 200, ex, new Map([['wrap', start]]))).toBeNull();
    // all members excluded and no start rectangle: its own geometry
    expect(compareAt(frames(wrapper), 5000, 5000, ex, null)?.id).toBe('wrap');
    // only one excluded: the frame shrinks to the other card
    expect(compareAt(frames(wrapper), 600, 350, new Set(['a']))?.id).toBe('wrap');
    expect(compareAt(frames(wrapper), 200, 150, new Set(['a']))).toBeNull();
  });

  it('asks for every frame rectangle, in list order, even after a hit', () => {
    const scene = frames(OUTER, INNER, TWIN);
    const { rectOf, hasCard } = installScene(v1(), scene);
    const asked: string[] = [];
    const found = frameAt(scene.frames as Frame[], 150, 150, (fr: Frame) => {
      asked.push(fr.id);
      return frameRect(fr, rectOf, hasCard);
    });
    expect(asked).toEqual(['outer', 'inner', 'twin']);
    expect(found?.id).toBe('inner');
    const none = frameAt([], 0, 0, () => {
      throw new Error('no frame, no rectangle');
    });
    expect(none).toBeNull();
  });

  it('returns the very frame object it was given', () => {
    const scene = frames(OUTER, INNER);
    const { rectOf, hasCard } = installScene(v1(), scene);
    const found = frameAt(scene.frames as Frame[], 150, 150, (fr: Frame) =>
      frameRect(fr, rectOf, hasCard),
    );
    expect(found).toBe(INNER);
  });

  it('matches v1 on 800 generated scenes, points, excludes and drag starts', () => {
    const r = makeRng(0xa7ea);
    let hits = 0;
    let nested = 0;
    for (let i = 0; i < 800; i++) {
      const scene = genScene(r);
      if (!scene.frames.length) scene.frames.push(randomFrame(r, scene));
      const exclude = randomExclude(r, scene);
      const drop = randomDrop(r, scene);
      const { rectOf, hasCard } = installScene(v1(), scene);
      v1().set('dropStart', drop);
      // aim at a real frame rectangle (as v1 sees it) about as often as not
      let px = genNum(r);
      let py = genNum(r);
      if (r.chance(0.7)) {
        const target = r.pick(scene.frames);
        const rect = v1().fn.frameRect(target, exclude) as Rect;
        const edge = r.pick([0, 0.5, 1, 1, 0, 0.25]);
        px = rect.x + rect.w * edge;
        py = rect.y + rect.h * r.pick([0, 0.5, 1, 0.75]);
      }
      const mine = frameAt(scene.frames as Frame[], px, py, (fr: Frame) =>
        frameRect(fr, rectOf, hasCard, exclude, drop?.get(fr.id)),
      );
      const theirs = v1().fn.frameAt(px, py, exclude) as SceneFrame | null;
      expect(mine === theirs, `case ${i}: new ${mine?.id}, v1 ${theirs?.id}`).toBe(true);
      if (mine) hits++;
      const holding = scene.frames.filter((fr: Frame) => {
        const rect = v1().fn.frameRect(fr, exclude) as Rect;
        return px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h;
      });
      if (holding.length > 1) nested++;
    }
    expect(hits).toBeGreaterThan(250);
    expect(nested).toBeGreaterThan(30);
  });
});

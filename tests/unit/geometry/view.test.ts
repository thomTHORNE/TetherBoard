// screenToWorld, zoomViewAt and fitViewToRects. They are new pure cores with
// no v1 counterpart, so each is tested through the v1 function that wraps the
// same maths: toWorld, zoomAt and fitAll (its non-empty branch).
//
// v1 setup: `view` is set through the oracle; #viewport gets a stubbed
// getBoundingClientRect (origin) and clientWidth/clientHeight (size), and the
// new side gets the same origin and size.
//
// What the canvas wrapper must do (modules.md §3.2 risks). v1's zoomAt
// MUTATES `view` in place, while fitAll and restoreView REPLACE it, and the
// persisted `tether-view-v2-*` JSON has the key order of the object that was
// last written: x,y,k after zoomAt on a restored view, k,x,y after fitAll
// (then kept by later zooms). zoomViewAt returns a new View, so the wrapper
// must assign its fields onto the live `view` (view.x = next.x; ...) and keep
// the live object; after fitViewToRects it must replace `view` with the
// returned object. The "wrapper" tests below show that doing exactly that
// reproduces v1's persisted JSON, key order included.
import { describe, expect, it } from 'vitest';
import type { Rect, View } from '../../../src/schema/types';
import { fitViewToRects, screenToWorld, zoomViewAt } from './subject';
import {
  deepFreeze,
  expectSame,
  genNum,
  genScene,
  installScene,
  makeRng,
  shape,
  stubViewport,
  useV1,
  type Rng,
  type Scene,
} from './helpers';

const v1 = useV1();

type Viewport = { left: number; top: number; width: number; height: number };
const VP: Viewport = { left: 0, top: 0, width: 1280, height: 720 };
const originOf = (vp: Viewport) => ({ x: vp.left, y: vp.top });

describe('screenToWorld (v1 toWorld)', () => {
  function compare(view: View, vp: Viewport, cx: number, cy: number, label?: string): unknown {
    stubViewport(v1(), vp);
    v1().set('view', structuredClone(view));
    const theirs = v1().fn.toWorld(cx, cy);
    const mine = screenToWorld(deepFreeze(structuredClone(view)), originOf(vp), cx, cy);
    expectSame(mine, theirs, label);
    return mine;
  }

  it('identity view at the viewport origin: the point itself', () => {
    expect(compare({ x: 0, y: 0, k: 1 }, VP, 120, 45)).toEqual({ x: 120, y: 45 });
  });

  it('subtracts the viewport origin and the pan, then divides by the zoom', () => {
    const got = compare({ x: 100, y: -50, k: 2 }, { ...VP, left: 20, top: 30 }, 420, 230);
    expect(got).toEqual({ x: (420 - 20 - 100) / 2, y: (230 - 30 + 50) / 2 });
    expect(Object.keys(got as object)).toEqual(['x', 'y']);
  });

  it('awkward views: zero, negative and tiny zoom, huge pan, fractions', () => {
    for (const view of [
      { x: 0, y: 0, k: 0 },
      { x: 5, y: 5, k: 0 },
      { x: 0, y: 0, k: -1 },
      { x: 1e21, y: -1e21, k: 0.2 },
      { x: 0.1, y: 0.2, k: 2.5 },
      { x: -0, y: -0, k: 1 },
      { x: NaN, y: 0, k: 1 },
      { x: 0, y: 0, k: Infinity },
    ]) {
      compare(view, { left: 0.5, top: -0.5, width: 800, height: 600 }, 0.5, -0.5, shape(view));
      compare(view, VP, 640, 360, shape(view));
    }
  });

  it('does not change the view it is given', () => {
    const view = deepFreeze({ x: 3, y: 4, k: 2 });
    expect(screenToWorld(view, { x: 1, y: 1 }, 9, 9)).toEqual({ x: 2.5, y: 2 });
    expect(view).toEqual({ x: 3, y: 4, k: 2 });
  });

  it('matches v1 on 600 generated views, origins and points', () => {
    const r = makeRng(0x70d0);
    for (let i = 0; i < 600; i++) {
      const view = genView(r);
      const vp = genViewport(r);
      compare(view, vp, genNum(r), genNum(r), `case ${i}`);
    }
  });
});

function genView(r: Rng): View {
  const k = r.chance(0.7)
    ? r.pick([0.2, 0.5, 1, 1.25, 2, 2.5, 0.3333, r.next() * 2.3 + 0.2])
    : genNum(r);
  return { x: genNum(r), y: genNum(r), k };
}

function genViewport(r: Rng): Viewport {
  return {
    left: r.chance(0.5) ? 0 : genNum(r, 0),
    top: r.chance(0.5) ? 0 : genNum(r, 0),
    width: r.pick([0, 100, 179, 180, 181, 640, 800, 1280, 1920, 2560, r.int(3000) + 0.5, -50]),
    height: r.pick([0, 100, 219, 220, 221, 480, 720, 1080, 1440, r.int(2000) + 0.25, -50]),
  };
}

describe('zoomViewAt (v1 zoomAt)', () => {
  /**
   * v1 zoomAt on a copy of `view` (kept in place, as v1 does) against the new
   * function on another copy. The values and the key order of the result are
   * pinned to v1's resulting view object, so `view` must be x, y, k ordered.
   */
  function compare(
    view: View,
    vp: Viewport,
    cx: number,
    cy: number,
    factor: number,
    label?: string,
  ): View {
    stubViewport(v1(), vp);
    const live = structuredClone(view);
    v1().set('view', live);
    v1().fn.zoomAt(cx, cy, factor);
    expect(v1().get('view'), 'v1 zoomAt must keep the same view object').toBe(live);

    const frozen = deepFreeze(structuredClone(view)); // a write would throw
    const mine = zoomViewAt(frozen, originOf(vp), cx, cy, factor);
    expectSame(mine, live, label);
    expect(frozen, 'zoomViewAt must not change the view it is given').toEqual(view);
    return mine;
  }

  it('zooming at the point under the pointer keeps that point still', () => {
    const got = compare({ x: 0, y: 0, k: 1 }, VP, 400, 300, 2);
    // world point (400, 300) stays at screen (400, 300): x = 400 - 400 * 2
    expect(got).toEqual({ x: -400, y: -300, k: 2 });
  });

  it('the result is { x, y, k } in that key order', () => {
    const got = compare({ x: 10, y: 20, k: 1 }, VP, 5, 5, 1.1);
    expect(Object.keys(got)).toEqual(['x', 'y', 'k']);
  });

  it('subtracts the viewport origin from the pointer', () => {
    compare({ x: 10, y: 20, k: 1 }, { ...VP, left: 100, top: 50 }, 300, 250, 1.25);
    compare({ x: 10, y: 20, k: 1.5 }, { ...VP, left: -30.5, top: 7.25 }, 300, 250, 0.8);
  });

  describe('the zoom is clamped to [0.2, 2.5]', () => {
    it('too big: 2.5', () => {
      expect(compare({ x: 0, y: 0, k: 1 }, VP, 0, 0, 10).k).toBe(2.5);
      expect(compare({ x: 0, y: 0, k: 2.4 }, VP, 50, 50, 1.5).k).toBe(2.5);
      expect(compare({ x: 0, y: 0, k: 1 }, VP, 0, 0, Infinity).k).toBe(2.5);
    });
    it('too small: 0.2', () => {
      expect(compare({ x: 0, y: 0, k: 1 }, VP, 0, 0, 0.01).k).toBe(0.2);
      expect(compare({ x: 0, y: 0, k: 0.25 }, VP, 50, 50, 0.5).k).toBe(0.2);
      expect(compare({ x: 0, y: 0, k: 1 }, VP, 0, 0, 0).k).toBe(0.2);
      expect(compare({ x: 0, y: 0, k: 1 }, VP, 0, 0, -3).k).toBe(0.2);
      expect(compare({ x: 0, y: 0, k: 1 }, VP, 0, 0, -Infinity).k).toBe(0.2);
    });
    it('exactly on the limits, and one step either side', () => {
      for (const [k, factor] of [
        [1, 2.5],
        [1, 0.2],
        [2.5, 1],
        [0.2, 1],
        [2.5, 1.0000001],
        [0.2, 0.9999999],
        [1.25, 2],
        [0.4, 0.5],
        [0.4, 0.4999999],
        [2, 1.25],
        [2, 1.2500001],
      ] as const) {
        compare({ x: 33, y: -44, k }, VP, 200, 100, factor, `${k} x ${factor}`);
      }
    });
    it('a limit-hitting zoom still moves the view by the clamped ratio (x and y use the clamped k)', () => {
      // k stays 2.5, so the ratio is 1 and x, y keep their values (up to rounding)
      const got = compare({ x: 12, y: 34, k: 2.5 }, VP, 600, 400, 3);
      expect(got.k).toBe(2.5);
      expect(got.x).toBeCloseTo(12, 9);
      expect(got.y).toBeCloseTo(34, 9);
    });
    it('NaN factor gives a NaN zoom (Math.min and Math.max pass NaN on)', () => {
      const got = compare({ x: 0, y: 0, k: 1 }, VP, 10, 10, NaN);
      expect(got.k).toBeNaN();
    });
  });

  it('awkward views: zero or negative zoom, huge pans, -0', () => {
    for (const view of [
      { x: 0, y: 0, k: 0 }, // k / view.k is Infinity
      { x: 5, y: -5, k: -1 },
      { x: 1e21, y: -1e21, k: 1 },
      { x: -0, y: -0, k: 1 },
      { x: 0.1, y: 0.2, k: 0.3 },
      { x: NaN, y: 0, k: 1 },
      { x: 0, y: 0, k: Infinity },
    ]) {
      for (const factor of [1, 1.1, 0.9, 3, 0.1]) {
        compare(view, VP, 640, 360, factor, `${shape(view)} x ${factor}`);
      }
    }
  });

  it('the world point under the pointer stays put (property, finite and unclamped)', () => {
    const r = makeRng(0x20a);
    let checked = 0;
    for (let i = 0; i < 400; i++) {
      const view = { x: r.int(2000) - 1000, y: r.int(2000) - 1000, k: 0.3 + r.next() * 1.9 };
      const vp = { left: r.int(300), top: r.int(200), width: 1280, height: 720 };
      const cx = vp.left + r.int(1280);
      const cy = vp.top + r.int(720);
      const factor = 0.5 + r.next() * 1.5;
      const next = zoomViewAt(view, originOf(vp), cx, cy, factor);
      const before = screenToWorld(view, originOf(vp), cx, cy);
      const after = screenToWorld(next, originOf(vp), cx, cy);
      expect(Math.abs(after.x - before.x)).toBeLessThan(1e-6);
      expect(Math.abs(after.y - before.y)).toBeLessThan(1e-6);
      if (next.k !== view.k * factor) continue; // clamped: the property still holds, count only free zooms
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('matches v1 on 800 generated views, pointers and factors', () => {
    const r = makeRng(0x200e);
    const factors = [0.9, 1.1, 1.25, 0.8, 1, 2, 0.5, 10, 0.01, 0, -1, NaN, Infinity, -Infinity];
    let clampedHigh = 0;
    let clampedLow = 0;
    for (let i = 0; i < 800; i++) {
      const view = genView(r);
      const factor = r.chance(0.6) ? r.pick(factors) : r.next() * 4;
      const got = compare(view, genViewport(r), genNum(r), genNum(r), factor, `case ${i}`);
      if (got.k === 2.5) clampedHigh++;
      if (got.k === 0.2) clampedLow++;
    }
    expect(clampedHigh).toBeGreaterThan(30);
    expect(clampedLow).toBeGreaterThan(30);
  });

  describe('what the canvas wrapper must do: assign in place, so the persisted key order survives', () => {
    const wrapperZoom = (view: View, next: View): void => {
      view.x = next.x;
      view.y = next.y;
      view.k = next.k;
    };

    it.each([
      ['a restored view (x, y, k)', { x: 10, y: 20, k: 1 }],
      ['a view after fitAll (k, x, y)', { k: 1, x: 10, y: 20 }],
    ])('%s: persisted JSON equals v1', (_name, start) => {
      stubViewport(v1(), VP);
      const live = structuredClone(start) as View;
      v1().set('view', live);
      v1().fn.zoomAt(300, 200, 1.1);
      v1().fn.zoomAt(100, 100, 0.9);

      const mine = structuredClone(start) as View;
      wrapperZoom(mine, zoomViewAt(mine, originOf(VP), 300, 200, 1.1));
      wrapperZoom(mine, zoomViewAt(mine, originOf(VP), 100, 100, 0.9));
      expect(JSON.stringify(mine)).toBe(JSON.stringify(v1().get('view')));
      expect(Object.keys(mine)).toEqual(Object.keys(start));
    });
  });
});

describe('fitViewToRects (v1 fitAll, non-empty branch)', () => {
  /**
   * v1 fitAll on the scene against the new function on the same card
   * rectangles. `maxK` undefined calls v1 with no argument (its default,
   * 1.1); the new side is then given 1.1.
   */
  function compare(scene: Scene, vp: Viewport, maxK?: number, label?: string): View {
    const { rectOf } = installScene(v1(), scene);
    stubViewport(v1(), vp);
    v1().fn.fitAll(...(maxK === undefined ? [] : [maxK]));
    const theirs = v1().get('view');
    const rects = scene.cards.map((c) => rectOf(c.id));
    const mine = fitViewToRects(rects, vp.width, vp.height, maxK ?? 1.1);
    expectSame(mine, theirs, label);
    return mine;
  }

  const one = (x: number, y: number, w?: number): Scene => ({
    cards: [{ id: 'a', x, y, ...(w === undefined ? {} : { w }) }],
    els: new Map(),
    frames: [],
  });
  const spread = (xs: [number, number][], size?: { width: number; height: number }): Scene => ({
    cards: xs.map(([x, y], i) => ({ id: `c${i}`, x, y })),
    els: new Map(
      size ? xs.map((_p, i): [string, { width: number; height: number }] => [`c${i}`, size]) : [],
    ),
    frames: [],
  });

  it('one card: fit, limited by maxK, centred; key order is k, x, y', () => {
    const got = compare(one(0, 0), VP);
    expect(got.k).toBe(1.1);
    expect(Object.keys(got)).toEqual(['k', 'x', 'y']);
    // centred: the card (264 x 90) in 1280 x 720, 20 px lower to leave room for the top bar
    expect(got.x).toBeCloseTo((1280 - 264 * 1.1) / 2, 9);
    expect(got.y).toBeCloseTo((720 - 90 * 1.1) / 2 + 20, 9);
  });

  it('without a maxK argument v1 uses 1.1 (a default parameter)', () => {
    const scene = one(0, 0);
    expect(compare(scene, VP).k).toBe(1.1);
    expect(compare(scene, VP, 1.1).k).toBe(1.1);
    expect(compare(scene, VP, 1).k).toBe(1);
  });

  it('limited by width, by height, by maxK, and by the 0.2 floor', () => {
    // wide spread: (1280 - 180) / (4000 + 264)
    const wide = compare(
      spread([
        [0, 0],
        [4000, 0],
      ]),
      VP,
    );
    expect(wide.k).toBeCloseTo(1100 / 4264, 12);
    // tall spread: (720 - 180 - 40) / (2000 + 90)
    const tall = compare(
      spread([
        [0, 0],
        [0, 2000],
      ]),
      VP,
    );
    expect(tall.k).toBeCloseTo(500 / 2090, 12);
    // small cards, bigger maxK
    expect(compare(one(0, 0), VP, 2).k).toBe(2);
    expect(compare(one(0, 0), VP, 0.5).k).toBe(0.5);
    // way too big: floor
    expect(
      compare(
        spread([
          [0, 0],
          [100000, 0],
        ]),
        VP,
      ).k,
    ).toBe(0.2);
    expect(
      compare(
        spread([
          [0, 0],
          [0, 100000],
        ]),
        VP,
      ).k,
    ).toBe(0.2);
    // maxK below the floor: the floor wins
    expect(compare(one(0, 0), VP, 0.1).k).toBe(0.2);
    expect(compare(one(0, 0), VP, 0).k).toBe(0.2);
  });

  it('negative and fractional positions; the bounding box of every card counts', () => {
    compare(
      spread([
        [-300.5, -80.25],
        [500, 40],
        [20, 700.75],
      ]),
      VP,
    );
    compare(
      spread([
        [-1e6, 0],
        [1e6, 0],
      ]),
      VP,
    );
    compare(
      spread([
        [0.1, 0.2],
        [0.30000000000000004, 0.4],
      ]),
      VP,
    );
    // a card inside the box of the others changes nothing
    const a = compare(
      spread([
        [0, 0],
        [1000, 600],
      ]),
      VP,
    );
    const b = compare(
      spread([
        [0, 0],
        [1000, 600],
        [500, 300],
      ]),
      VP,
    );
    expect(b).toEqual(a);
  });

  it('the padding: 90 on each side, plus 40 on top of the height', () => {
    // exactly fitting: extent (W - 180) wide gives k = 1 when maxK is 1
    const s = spread([[0, 0]], { width: 1100, height: 500 });
    const got = compare(s, VP, 1);
    expect(got.k).toBe(1);
    expect(got.x).toBe(90);
    expect(got.y).toBe(110 + 20);
  });

  it('uses measured element sizes, including zero and negative ones', () => {
    const scene: Scene = {
      cards: [
        { id: 'a', x: 0, y: 0 },
        { id: 'b', x: 300, y: 100 },
      ],
      els: new Map([
        ['a', { width: 0, height: 0, box: null }],
        ['b', { width: 0, height: 0, box: null }],
      ]),
      frames: [],
    };
    compare(scene, VP);
    // a single zero-extent card: (W - 180) / 0 is Infinity, so maxK decides
    const flat: Scene = {
      ...scene,
      cards: [{ id: 'a', x: 5, y: 5 }],
      els: new Map([['a', { width: 0, height: 0, box: null }]]),
    };
    expect(compare(flat, VP).k).toBe(1.1);
    // 0 / 0 is NaN when the viewport is exactly 180 wide: k is NaN
    expect(compare(flat, { ...VP, width: 180 }).k).toBeNaN();
    const neg: Scene = {
      ...scene,
      els: new Map([
        ['a', { width: -100, height: -50, box: null }],
        ['b', { width: -10, height: 5, box: null }],
      ]),
    };
    compare(neg, VP);
  });

  it('small or empty viewports: the zoom floor and negative pans', () => {
    for (const [width, height] of [
      [0, 0],
      [100, 100],
      [179, 219],
      [180, 220],
      [181, 221],
      [-50, -50],
      [300, 5000],
    ]) {
      compare(
        spread([
          [0, 0],
          [400, 300],
        ]),
        { left: 0, top: 0, width, height },
        undefined,
        `${width}x${height}`,
      );
    }
  });

  it('the viewport origin is irrelevant (fit uses sizes only)', () => {
    const scene = spread([
      [0, 0],
      [400, 300],
    ]);
    const a = compare(scene, VP);
    const b = compare(scene, { ...VP, left: 300, top: 200 });
    expect(b).toEqual(a);
  });

  it('does not change the rectangles it is given', () => {
    const rects: Rect[] = deepFreeze([
      { x: 0, y: 0, w: 264, h: 90 },
      { x: 500, y: 300, w: 264, h: 90 },
    ]);
    const got = fitViewToRects(rects, 1280, 720, 1.1);
    expect(got.k).toBeGreaterThan(0.2);
  });

  it('matches v1 on 600 generated scenes, viewports and maxK values', () => {
    const r = makeRng(0xf17a11);
    const maxKs = [undefined, undefined, 1.1, 1, 0.5, 2.5, 0.1, 3, Infinity, 0.2, 1.5];
    const seen = { floor: 0, max: 0, fit: 0 };
    for (let i = 0; i < 600; i++) {
      const scene = genScene(r);
      if (r.chance(0.4)) {
        // a small cluster, so that maxK (not the box size) can be the limit
        scene.els.clear();
        for (const c of scene.cards) {
          c.x = r.int(200) - 100;
          c.y = r.int(150) - 75;
        }
      }
      const maxK = r.pick(maxKs);
      const got = compare(scene, genViewport(r), maxK, `case ${i}`);
      if (got.k === 0.2) seen.floor++;
      else if (got.k === (maxK ?? 1.1)) seen.max++;
      else seen.fit++;
    }
    expect(seen.floor).toBeGreaterThan(40);
    expect(seen.max).toBeGreaterThan(20);
    expect(seen.fit).toBeGreaterThan(40);
  });

  it('what the canvas wrapper must do: replace `view` with the result (key order k, x, y)', () => {
    const scene = spread([
      [0, 0],
      [400, 300],
    ]);
    const { rectOf } = installScene(v1(), scene);
    stubViewport(v1(), VP);
    v1().set('view', { x: 1, y: 2, k: 3 });
    v1().fn.fitAll();
    const next = fitViewToRects(
      scene.cards.map((c) => rectOf(c.id)),
      1280,
      720,
      1.1,
    );
    expect(JSON.stringify(next)).toBe(JSON.stringify(v1().get('view')));
    expect(JSON.stringify(next)).toMatch(/^\{"k":.*,"x":.*,"y":.*\}$/);
  });
});

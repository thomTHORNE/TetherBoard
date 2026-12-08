// facing, sidePoint, nearestSide, pinAnchor and SIDES against v1. All of them
// are closure-free in v1, so the oracle is called directly.
import { describe, expect, it } from 'vitest';
import type { Rect, Side } from '../../../src/schema/types';
import { SIDES, facing, nearestSide, pinAnchor, sidePoint } from './subject';
import {
  deepFreeze,
  expectSame,
  genNum,
  genRect,
  genSize,
  genTarget,
  makeRng,
  shape,
  useV1,
} from './helpers';

const v1 = useV1();

const SQUARE: Rect = { x: 0, y: 0, w: 100, h: 100 }; // centre (50, 50), thresholds 90 / 90
const WIDE: Rect = { x: 0, y: 0, w: 400, h: 40 }; // centre (200, 20), thresholds 240 / 60

describe('SIDES', () => {
  it('is v1 SIDES: top, right, bottom, left (the order is the nearestSide tie-break)', () => {
    expectSame(SIDES, v1().get('SIDES'));
    expect([...SIDES]).toEqual(['top', 'right', 'bottom', 'left']);
  });
});

describe('facing', () => {
  // [name, rect, tx, ty, expected]. The expected side is written from the v1
  // source; each row is also checked against v1 itself.
  const rows: [string, Rect, number, number, Side][] = [
    ['target far to the right', SQUARE, 500, 50, 'right'],
    ['target far to the left', SQUARE, -400, 50, 'left'],
    ['target far below', SQUARE, 50, 500, 'bottom'],
    ['target far above', SQUARE, 50, -400, 'top'],
    ['a little right of centre, level', SQUARE, 60, 50, 'right'],
    ['a little left of centre, level', SQUARE, 40, 50, 'left'],
    // Horizontal needs a strict `>`: an exact tie goes to the vertical branch.
    ['tie, down-right diagonal: vertical, bottom', SQUARE, 140, 140, 'bottom'],
    ['tie, up-left diagonal: vertical, top', SQUARE, -40, -40, 'top'],
    ['tie, up-right diagonal: vertical, top', SQUARE, 140, -40, 'top'],
    ['tie, down-left diagonal: vertical, bottom', SQUARE, -40, 140, 'bottom'],
    ['one step past the tie: horizontal wins', SQUARE, 141, 140, 'right'],
    ['one step short of the tie: vertical wins', SQUARE, 139, 140, 'bottom'],
    ['target exactly at the centre: dy = 0 is not > 0, so top', SQUARE, 50, 50, 'top'],
    ['directly below, dx = 0', SQUARE, 50, 51, 'bottom'],
    ['dy = 0 and dx < 0', SQUARE, 49, 50, 'left'],
    ['wide rect, tie 240:60 goes vertical', WIDE, 200 + 240, 20 + 60, 'bottom'],
    ['wide rect, just past the tie goes horizontal', WIDE, 200 + 241, 20 + 60, 'right'],
    ['wide rect, short dx and far dy: vertical', WIDE, 200 + 100, 20 - 70, 'top'],
    ['zero-size rect', { x: 5, y: 5, w: 0, h: 0 }, 5, 5, 'top'],
    ['zero-size rect, target to the left', { x: 5, y: 5, w: 0, h: 0 }, -100, 5, 'left'],
    // w / 2 + 40 is -60, so the horizontal ratio is negative and never wins.
    [
      'negative width: horizontal can never win, dy = 0 gives top',
      { x: 0, y: 0, w: -200, h: 100 },
      300,
      50,
      'top',
    ],
    ['NaN target: every comparison false, so top', SQUARE, NaN, NaN, 'top'],
    ['NaN dx, target below: bottom', SQUARE, NaN, 500, 'bottom'],
    ['infinite dx: right', SQUARE, Infinity, 50, 'right'],
    [
      'infinite dx and dy: Infinity > Infinity is false, so bottom',
      SQUARE,
      Infinity,
      Infinity,
      'bottom',
    ],
    ['-Infinity dx: left', SQUARE, -Infinity, 50, 'left'],
  ];
  it.each(rows)('%s', (_name, r, tx, ty, expected) => {
    expect(facing(r, tx, ty)).toBe(expected);
    expect(v1().fn.facing(r, tx, ty)).toBe(expected);
  });

  it('works on a frozen rectangle', () => {
    const r = deepFreeze({ x: 1, y: 2, w: 3, h: 4 });
    expect(facing(r, 9, 9)).toBe(v1().fn.facing(r, 9, 9));
  });

  it('matches v1 on 600 generated rectangles and targets, all four sides appear', () => {
    const r = makeRng(0xfacade);
    const seen = new Set<string>();
    for (let i = 0; i < 600; i++) {
      const rect = genRect(r);
      const t = genTarget(r, rect);
      const got = facing(rect, t.x, t.y);
      seen.add(got);
      expectSame(got, v1().fn.facing(rect, t.x, t.y), `case ${i}`);
    }
    expect([...seen].sort()).toEqual(['bottom', 'left', 'right', 'top']);
  });
});

describe('sidePoint', () => {
  const R: Rect = { x: 10, y: 20, w: 100, h: 60 };
  it.each([
    ['left', { x: 10, y: 50, nx: -1, ny: 0 }],
    ['right', { x: 110, y: 50, nx: 1, ny: 0 }],
    ['top', { x: 60, y: 20, nx: 0, ny: -1 }],
    ['bottom', { x: 60, y: 80, nx: 0, ny: 1 }],
  ])('%s', (side, expected) => {
    const got = sidePoint(R, side as Side);
    expect(got).toEqual(expected);
    expectSame(got, v1().fn.sidePoint(R, side));
    // The key order is x, y, nx, ny (it reaches the path text and the DOM).
    expect(Object.keys(got)).toEqual(['x', 'y', 'nx', 'ny']);
  });

  // Anything that is not one of the four sides falls through to bottom.
  it.each([
    ['undefined', undefined],
    ['null', null],
    ['empty string', ''],
    ['an unknown side', 'center'],
    ['wrong case', 'TOP'],
    ['a number', 5],
    ['an object', {}],
  ])('unknown side (%s) is bottom', (_name, side) => {
    const got = sidePoint(R, side as unknown as Side);
    expect(got).toEqual({ x: 60, y: 80, nx: 0, ny: 1 });
    expectSame(got, v1().fn.sidePoint(R, side));
  });

  it('keeps -0, fractions and huge values exactly as v1 does', () => {
    for (const rect of [
      { x: -0, y: -0, w: 0, h: 0 },
      { x: 0.1, y: 0.2, w: 0.7, h: 0.9 },
      { x: -5, y: -5, w: 5, h: 5 },
      { x: 1e21, y: -1e21, w: 1e21, h: 3 },
    ]) {
      for (const side of [...SIDES, undefined]) {
        expectSame(sidePoint(rect, side), v1().fn.sidePoint(rect, side), `${shape(rect)} ${side}`);
      }
    }
  });

  it('matches v1 on 600 generated rectangles and sides', () => {
    const r = makeRng(0x51de);
    const sides = [...SIDES, undefined, 'x', '', null] as unknown as (Side | undefined)[];
    for (let i = 0; i < 600; i++) {
      const rect = genRect(r);
      const side = r.pick(sides);
      expectSame(sidePoint(rect, side), v1().fn.sidePoint(rect, side), `case ${i}`);
    }
  });
});

describe('nearestSide', () => {
  // Distances are measured to each side's midpoint. A candidate must be
  // strictly closer to replace the best so far, and SIDES is walked in order,
  // so ties go to the earlier of top, right, bottom, left.
  const rows: [string, Rect, number, number, Side][] = [
    ['next to the right edge', SQUARE, 130, 50, 'right'],
    ['next to the left edge', SQUARE, -30, 50, 'left'],
    ['above', SQUARE, 50, -30, 'top'],
    ['below', SQUARE, 50, 130, 'bottom'],
    ['inside, near the bottom', SQUARE, 50, 90, 'bottom'],
    [
      'top and bottom tie (centre of a wide rect): top, the first',
      { x: 0, y: 0, w: 200, h: 100 },
      100,
      50,
      'top',
    ],
    [
      'left and right tie (centre of a tall rect): right, before left',
      { x: 0, y: 0, w: 100, h: 200 },
      50,
      100,
      'right',
    ],
    [
      'bottom and left tie at the bottom-left corner: bottom, before left',
      SQUARE,
      0,
      100,
      'bottom',
    ],
    ['top and right tie at the top-right corner: top, before right', SQUARE, 100, 0, 'top'],
    [
      'right and bottom tie at the bottom-right corner: right, before bottom',
      SQUARE,
      100,
      100,
      'right',
    ],
    ['top and left tie at the top-left corner: top, before left', SQUARE, 0, 0, 'top'],
    ['all four tie (centre of a square): top', SQUARE, 50, 50, 'top'],
    ['zero-size rect, all four tie: top', { x: 5, y: 5, w: 0, h: 0 }, 5, 5, 'top'],
    ['NaN point: no distance is < Infinity, so the initial right stays', SQUARE, NaN, 10, 'right'],
    ['infinite point: every distance is Infinity, so right stays', SQUARE, Infinity, 0, 'right'],
    ['NaN rect: right stays', { x: NaN, y: 0, w: 10, h: 10 }, 5, 5, 'right'],
  ];
  it.each(rows)('%s', (_name, r, px, py, expected) => {
    expect(nearestSide(r, px, py)).toBe(expected);
    expect(v1().fn.nearestSide(r, px, py)).toBe(expected);
  });

  it('matches v1 on 600 generated rectangles and points, all four sides appear', () => {
    const r = makeRng(0x4ea2);
    const seen = new Set<string>();
    for (let i = 0; i < 600; i++) {
      const rect = genRect(r);
      const t = genTarget(r, rect);
      const got = nearestSide(rect, t.x, t.y);
      seen.add(got);
      expectSame(got, v1().fn.nearestSide(rect, t.x, t.y), `case ${i}`);
    }
    expect([...seen].sort()).toEqual(['bottom', 'left', 'right', 'top']);
  });

  it('matches v1 on integer grids full of exact ties', () => {
    // Small integer coordinates make equal distances common.
    for (const rect of [SQUARE, { x: 0, y: 0, w: 4, h: 4 }, { x: -2, y: -2, w: 4, h: 8 }]) {
      for (let px = -6; px <= 10; px += 2) {
        for (let py = -6; py <= 10; py += 2) {
          expectSame(
            nearestSide(rect, px, py),
            v1().fn.nearestSide(rect, px, py),
            `${shape(rect)} ${px},${py}`,
          );
        }
      }
    }
  });
});

describe('pinAnchor', () => {
  const BOX = { x: 0, y: 0, w: 100, h: 100, box: true };
  const DOT = { x: 10, y: 10, w: 0, h: 0, box: false };

  it('a box pin anchors on the side of its box that faces the target', () => {
    expect(pinAnchor(BOX, 500, 50)).toEqual({ x: 100, y: 50, nx: 1, ny: 0 });
    expect(pinAnchor(BOX, -500, 50)).toEqual({ x: 0, y: 50, nx: -1, ny: 0 });
    expect(pinAnchor(BOX, 50, -500)).toEqual({ x: 50, y: 0, nx: 0, ny: -1 });
    expect(pinAnchor(BOX, 50, 500)).toEqual({ x: 50, y: 100, nx: 0, ny: 1 });
    for (const [tx, ty] of [
      [500, 50],
      [-500, 50],
      [50, -500],
      [50, 500],
      [140, 140],
      [50, 50],
    ] as const) {
      expectSame(pinAnchor(BOX, tx, ty), v1().fn.pinAnchor(BOX, tx, ty), `${tx},${ty}`);
      expectSame(pinAnchor(BOX, tx, ty), sidePoint(BOX, facing(BOX, tx, ty)), `${tx},${ty}`);
    }
  });

  it('a dot pin anchors 12 px from the dot, towards the target, with the direction as normal', () => {
    // 3-4-5 triangle: the unit vector is (0.6, 0.8).
    const got = pinAnchor(DOT, 13, 14);
    expect(got).toEqual({ x: 10 + (3 / 5) * 12, y: 10 + (4 / 5) * 12, nx: 3 / 5, ny: 4 / 5 });
    expectSame(got, v1().fn.pinAnchor(DOT, 13, 14));
    expect(Object.keys(got)).toEqual(['x', 'y', 'nx', 'ny']);
  });

  it('`|| 1`: a target exactly on the dot gives a zero direction, not NaN', () => {
    const got = pinAnchor(DOT, 10, 10);
    expect(got).toEqual({ x: 10, y: 10, nx: 0, ny: 0 });
    expectSame(got, v1().fn.pinAnchor(DOT, 10, 10));
  });

  it('`|| 1` also catches a NaN distance, which leaves NaN components', () => {
    // hypot(NaN, ..) is NaN, and NaN || 1 is 1, so dx / d is NaN / 1.
    for (const [tx, ty] of [
      [NaN, 5],
      [5, NaN],
      [NaN, NaN],
      [Infinity, 5],
      [-Infinity, -Infinity],
    ] as const) {
      expectSame(pinAnchor(DOT, tx, ty), v1().fn.pinAnchor(DOT, tx, ty), `${tx},${ty}`);
    }
    expect(pinAnchor(DOT, NaN, 5).nx).toBeNaN();
  });

  it('ignores the size of a dot pin (only `box` selects the branch)', () => {
    const odd = { x: 10, y: 10, w: 50, h: 50, box: false };
    expectSame(pinAnchor(odd, 40, 50), v1().fn.pinAnchor(odd, 40, 50));
    expectSame(pinAnchor(odd, 40, 50), pinAnchor(DOT, 40, 50));
  });

  it('a box pin with zero size still takes the box branch', () => {
    const flat = { x: 3, y: 4, w: 0, h: 0, box: true };
    expectSame(pinAnchor(flat, 9, 4), v1().fn.pinAnchor(flat, 9, 4));
    expectSame(pinAnchor(flat, 9, 4), sidePoint(flat, facing(flat, 9, 4)));
  });

  it('matches v1 on 600 generated pins and targets, both kinds', () => {
    const r = makeRng(0xa11c);
    let boxes = 0;
    for (let i = 0; i < 600; i++) {
      const isBox = r.chance(0.5);
      const pin = isBox
        ? { x: genNum(r), y: genNum(r), w: genSize(r), h: genSize(r), box: true }
        : { x: genNum(r), y: genNum(r), w: 0, h: 0, box: false };
      if (isBox) boxes++;
      const t = r.chance(0.1) ? { x: pin.x, y: pin.y } : genTarget(r, pin);
      expectSame(pinAnchor(pin, t.x, t.y), v1().fn.pinAnchor(pin, t.x, t.y), `case ${i}`);
    }
    expect(boxes).toBeGreaterThan(200);
  });
});

// ensureSides and linkGeom against v1.
//
// v1 setup (modules.md §3.2): both functions read `state.cards` and
// `cardEls` through rectOf and pinRect. Each test installs a "scene" into the
// oracle (cards, stubbed card elements, no frames) and gives the new module
// the same measurement as plain functions. Every case runs on two separate
// copies of the link, so what each side did to its link (ensureSides fills
// missing sides in place) is compared too.
import { describe, expect, it } from 'vitest';
import type { Link, PinRect, Point } from '../../../src/schema/types';
import { ensureSides, linkGeom } from './subject';
import {
  expectSame,
  expectSameOutcomeAndTarget,
  genLinkFor,
  genScene,
  installScene,
  makeRng,
  outcome,
  shape,
  useV1,
  type ElSpec,
  type Scene,
  type SceneCard,
} from './helpers';

const v1 = useV1();

const asLink = (l: unknown): Link => l as Link;

// A scene with plain cards, image cards with pin boxes, and the awkward ones.
const IMG_EL = {
  width: 300,
  height: 200,
  box: { left: 10, top: 20, width: 280, height: 160 },
};
const MARKS = [
  { id: 'p1', x: 0.5, y: 0.5 }, // a dot
  { id: 'p2', x: 0.1, y: 0.2, w: 0.5, h: 0.5 }, // a box
];
function stage(): Scene {
  const cards: SceneCard[] = [
    { id: 'a', x: 0, y: 0 },
    { id: 'b', x: 600, y: 0 },
    { id: 'i', x: 0, y: 300, marks: MARKS },
    { id: 'j', x: 700, y: 300, marks: MARKS },
    { id: 'h', x: 0, y: 600, marks: MARKS }, // its image box is hidden
    { id: 'n', x: 0, y: 800, marks: MARKS }, // an element without an image box
    { id: 'wide', x: -100, y: -100, w: 500 },
  ];
  const els = new Map<string, ElSpec>([
    ['i', IMG_EL],
    ['j', IMG_EL],
    ['h', { ...IMG_EL, box: { ...IMG_EL.box, hidden: true } }],
    ['n', { width: 300, height: 200, box: null }],
  ]);
  return { cards, els, frames: [] };
}

/** Runs ensureSides on both sides, each on its own copy; returns the new side's link. */
function compareEnsure(scene: Scene, link: unknown, label?: string): Link {
  const { rectOf } = installScene(v1(), scene);
  const mine = structuredClone(link) as Link;
  const theirs = structuredClone(link) as Link;
  expectSameOutcomeAndTarget(
    { run: () => ensureSides(mine, rectOf), target: mine },
    { run: () => v1().fn.ensureSides(theirs), target: theirs },
    label,
  );
  return mine;
}

describe('ensureSides', () => {
  const base = { id: 'l1', a: 'a', b: 'b', dir: 'forward' };

  it('fills both sides from where the other card is, and returns nothing', () => {
    const { rectOf } = installScene(v1(), stage());
    const l = asLink({ ...base });
    expect(ensureSides(l, rectOf)).toBeUndefined();
    expect(l).toEqual({ ...base, as: 'right', bs: 'left' });
    expect(Object.keys(l)).toEqual(['id', 'a', 'b', 'dir', 'as', 'bs']);
    compareEnsure(stage(), base);
  });

  it('a card to the left, above and below', () => {
    const cases: [string, string, string, string][] = [
      ['b', 'a', 'left', 'right'],
      ['a', 'i', 'bottom', 'top'],
      ['i', 'a', 'top', 'bottom'],
    ];
    for (const [a, b, as, bs] of cases) {
      const l = compareEnsure(stage(), { ...base, a, b }, `${a}->${b}`);
      expect([l.as, l.bs]).toEqual([as, bs]);
    }
  });

  it('fills only the missing side, and appends it after the existing keys', () => {
    // bs is kept even though the layout would say 'left'.
    const l1 = compareEnsure(stage(), { ...base, bs: 'top' });
    expect(l1).toEqual({ ...base, bs: 'top', as: 'right' });
    expect(Object.keys(l1)).toEqual(['id', 'a', 'b', 'dir', 'bs', 'as']);

    const l2 = compareEnsure(stage(), { ...base, as: 'bottom' });
    expect(l2).toEqual({ ...base, as: 'bottom', bs: 'left' });
    expect(Object.keys(l2)).toEqual(['id', 'a', 'b', 'dir', 'as', 'bs']);
  });

  it('the side that is missing is computed from the other card, not from the existing side', () => {
    // Even with as = 'top' the new bs still looks at card a's centre.
    const l = compareEnsure(stage(), { ...base, as: 'top' });
    expect(l.bs).toBe('left');
  });

  it('does nothing, and does not measure, when both sides are present', () => {
    // Cards that do not exist: measuring them would throw. v1 returns before it looks.
    const scene = stage();
    const calls: string[] = [];
    const { rectOf } = installScene(v1(), scene);
    const l = asLink({ ...base, a: 'gone', b: 'gone2', as: 'top', bs: 'bottom' });
    ensureSides(l, (id: string) => {
      calls.push(id);
      return rectOf(id);
    });
    expect(calls).toEqual([]);
    expect(l).toEqual({ ...base, a: 'gone', b: 'gone2', as: 'top', bs: 'bottom' });
    compareEnsure(scene, { ...base, a: 'gone', b: 'gone2', as: 'top', bs: 'bottom' });
    // Unknown side names count as present too.
    const odd = compareEnsure(scene, { ...base, as: 'center', bs: 'x' });
    expect(odd).toEqual({ ...base, as: 'center', bs: 'x' });
  });

  it('measures a first, then b, once each (v1 order), only when a side is missing', () => {
    const calls: string[] = [];
    const { rectOf } = installScene(v1(), stage());
    ensureSides(asLink({ ...base }), (id: string) => {
      calls.push(id);
      return rectOf(id);
    });
    expect(calls).toEqual(['a', 'b']);
  });

  it('treats every falsy side as missing, and every truthy one as present', () => {
    for (const falsy of [undefined, null, '', 0, false, NaN]) {
      const l = compareEnsure(stage(), { ...base, as: falsy, bs: falsy }, `falsy ${String(falsy)}`);
      expect([l.as, l.bs]).toEqual(['right', 'left']);
    }
    for (const truthy of ['center', ' ', '0', 'TOP', 1, true, {}]) {
      const l = compareEnsure(
        stage(),
        { ...base, as: truthy, bs: 'top' },
        `truthy ${String(truthy)}`,
      );
      expect(shape(l.as)).toBe(shape(truthy));
    }
    // One truthy and one falsy: only the falsy one is filled.
    const l = compareEnsure(stage(), { ...base, as: 'center', bs: '' });
    expect([l.as, l.bs]).toEqual(['center', 'left']);
  });

  it('a link from a card to itself faces top on both ends (centre to own centre)', () => {
    const l = compareEnsure(stage(), { ...base, a: 'i', b: 'i' });
    expect([l.as, l.bs]).toEqual(['top', 'top']);
  });

  it('measures a card with a width field (no element) and a card with an element', () => {
    // 'wide' has w = 500 and no element; 'i' and 'j' are measured from their elements.
    const l = compareEnsure(stage(), { ...base, a: 'wide', b: 'a' });
    expect(l.as).toBeTruthy();
    compareEnsure(stage(), { ...base, a: 'i', b: 'j' });
    compareEnsure(stage(), { ...base, a: 'j', b: 'i' });
  });

  it('a link to a card that does not exist throws a TypeError and changes nothing', () => {
    for (const link of [
      { ...base, a: 'ghost' },
      { ...base, b: 'ghost' },
      { ...base, a: 'ghost', b: 'ghost' },
      { ...base, as: 'top', b: 'ghost' }, // bs is missing, so b is measured
    ]) {
      const { rectOf } = installScene(v1(), stage());
      const mine = structuredClone(link) as Link;
      expect(outcome(() => ensureSides(mine, rectOf))).toEqual({ threw: 'TypeError' });
      expect(shape(mine)).toBe(shape(link));
      compareEnsure(stage(), link, shape(link));
    }
  });

  it('matches v1 on 600 generated scenes and links', () => {
    const r = makeRng(0xe5e5);
    let filled = 0;
    let threw = 0;
    for (let i = 0; i < 600; i++) {
      const scene = genScene(r);
      const link = genLinkFor(r, scene);
      const got = compareEnsure(scene, link, `case ${i}`);
      if (shape(got) !== shape(link)) filled++;
      const { rectOf } = installScene(v1(), scene);
      if ('threw' in outcome(() => ensureSides(asLink(structuredClone(link)), rectOf))) threw++;
    }
    expect(filled).toBeGreaterThan(150);
    expect(threw).toBeGreaterThan(5);
  });
});

describe('linkGeom', () => {
  const base = { id: 'l1', a: 'a', b: 'b', dir: 'forward' };

  type Run = { geom: unknown; link: Link; calls: string[] };

  /** Compares both sides; returns the new side's result, link and pinRect calls. */
  function compareGeom(scene: Scene, link: unknown, label?: string): Run {
    const { rectOf, pinRect } = installScene(v1(), scene);
    const mine = structuredClone(link) as Link;
    const theirs = structuredClone(link) as Link;
    const calls: string[] = [];
    const spy = (cardId: string, pinId: string): PinRect | null => {
      calls.push(`${cardId}/${pinId}`);
      return pinRect(cardId, pinId);
    };
    let geom: unknown;
    expectSameOutcomeAndTarget(
      {
        run: () => (geom = linkGeom(mine, rectOf, spy)),
        target: mine,
      },
      { run: () => v1().fn.linkGeom(theirs), target: theirs },
      label,
    );
    return { geom, link: mine, calls };
  }

  it('a plain link between two cards: right side to left side, with the capped offset', () => {
    const { geom, link } = compareGeom(stage(), base);
    expect(geom).toEqual({
      pa: { x: 264, y: 45, nx: 1, ny: 0 },
      pb: { x: 600, y: 45, nx: -1, ny: 0 },
      d: 'M 264 45 C 404 45, 460 45, 600 45',
      mid: { x: 432, y: 45 },
    });
    // key order: pa, pb, then curve's d, mid
    expect(Object.keys(geom as object)).toEqual(['pa', 'pb', 'd', 'mid']);
    // ensureSides ran: the link now carries its sides
    expect(link).toEqual({ ...base, as: 'right', bs: 'left' });
  });

  it('uses the stored sides, and an unknown side name draws from the bottom', () => {
    const r = compareGeom(stage(), { ...base, as: 'top', bs: 'top' });
    expect((r.geom as { pa: Point }).pa).toMatchObject({ x: 132, y: 0 });
    const odd = compareGeom(stage(), { ...base, as: 'center', bs: 'x' });
    expect(odd.geom).toMatchObject({
      pa: { x: 132, y: 90, nx: 0, ny: 1 },
      pb: { x: 732, y: 90, nx: 0, ny: 1 },
    });
  });

  it('a dot pin on the start card: the anchor is 12 px from the pin, towards the other end', () => {
    const { geom, calls } = compareGeom(stage(), { ...base, a: 'i', am: 'p1' });
    const { pa } = geom as { pa: { x: number; y: number; nx: number; ny: number } };
    // pin p1 is at 10 + 0.5 * 280, 320 + 0.5 * 160 = (150, 400)
    expect(Math.hypot(pa.x - 150, pa.y - 400)).toBeCloseTo(12, 9);
    expect(Math.hypot(pa.nx, pa.ny)).toBeCloseTo(1, 9);
    expect(calls).toEqual(['i/p1']);
  });

  it('a dot pin on the end card: the anchor is 12 px from the pin, towards the start anchor', () => {
    const { geom, calls } = compareGeom(stage(), { ...base, b: 'j', bm: 'p1' });
    const { pb } = geom as { pb: { x: number; y: number } };
    // pin p1 on j: (700 + 10 + 140, 300 + 20 + 80)
    expect(Math.hypot(pb.x - 850, pb.y - 400)).toBeCloseTo(12, 9);
    expect(calls).toEqual(['j/p1']);
  });

  it('a box pin anchors on a side of the pin box that faces the other end', () => {
    // p2 on i is the box (10 + 28, 320 + 32, 140 x 80)
    const { geom } = compareGeom(stage(), { ...base, a: 'i', b: 'j', am: 'p2', bm: 'p2' });
    const { pa, pb } = geom as { pa: { nx: number; ny: number }; pb: { nx: number; ny: number } };
    expect(pa).toMatchObject({ nx: 1, ny: 0 });
    expect(pb).toMatchObject({ nx: -1, ny: 0 });
  });

  it('pins on both ends, a dot and a box', () => {
    compareGeom(stage(), { ...base, a: 'i', b: 'j', am: 'p1', bm: 'p2' });
    compareGeom(stage(), { ...base, a: 'i', b: 'j', am: 'p2', bm: 'p1' });
    compareGeom(stage(), { ...base, a: 'i', b: 'j', am: 'p1', bm: 'p1' });
    compareGeom(stage(), { ...base, a: 'j', b: 'i', am: 'p2', bm: 'p2', as: 'left', bs: 'right' });
  });

  it('when only the end has a pin, the start anchor aims at the pin centre', () => {
    const { calls } = compareGeom(stage(), { ...base, a: 'a', b: 'j', bm: 'p2' });
    expect(calls).toEqual(['j/p2']);
  });

  it('a pin that cannot be measured falls back to the card side (pinRect is null)', () => {
    for (const [card, pin] of [
      ['i', 'p9'], // no such pin
      ['h', 'p1'], // image box hidden
      ['n', 'p1'], // no image box
      ['a', 'p1'], // card has no element
    ] as const) {
      const { calls } = compareGeom(stage(), { ...base, a: card, am: pin }, `${card}/${pin}`);
      expect(calls).toEqual([`${card}/${pin}`]);
      compareGeom(stage(), { ...base, b: card, bm: pin }, `${card}/${pin} at the end`);
    }
  });

  it('only asks for a pin when the pin id is truthy', () => {
    for (const am of [undefined, null, '', 0]) {
      const { calls } = compareGeom(stage(), { ...base, a: 'i', am }, `am ${String(am)}`);
      expect(calls).toEqual([]);
    }
    const both = compareGeom(stage(), { ...base, a: 'i', b: 'j', am: 'p1', bm: 'p2' });
    expect(both.calls).toEqual(['i/p1', 'j/p2']); // start first, then end (v1 order)
  });

  it('fills missing sides in place even when pins are used on both ends', () => {
    const { link } = compareGeom(stage(), { ...base, a: 'i', b: 'j', am: 'p1', bm: 'p1' });
    expect(link.as).toBeTruthy();
    expect(link.bs).toBeTruthy();
  });

  it('a link to a card that does not exist throws a TypeError', () => {
    for (const link of [
      { ...base, b: 'ghost' },
      { ...base, a: 'ghost' },
      { ...base, a: 'ghost', as: 'top', bs: 'top' },
      { ...base, b: 'ghost', as: 'top', bs: 'top' },
    ]) {
      const { rectOf, pinRect } = installScene(v1(), stage());
      expect(outcome(() => linkGeom(structuredClone(link) as Link, rectOf, pinRect))).toEqual({
        threw: 'TypeError',
      });
      compareGeom(stage(), link, shape(link));
    }
  });

  it('prints the same path text for awkward numbers', () => {
    const scene: Scene = {
      cards: [
        { id: 'a', x: 0.1, y: 0.2 },
        { id: 'b', x: 1e21, y: 0.30000000000000004, w: 1 / 3 },
        { id: 'z', x: -0, y: -0, w: 0 },
      ],
      els: new Map(),
      frames: [],
    };
    compareGeom(scene, base);
    compareGeom(scene, { ...base, a: 'z', b: 'a' });
    compareGeom(scene, { ...base, a: 'z', b: 'z' });
  });

  it('matches v1 on 800 generated scenes and links (pins, hidden boxes, junk sides)', () => {
    const r = makeRng(0x11c0);
    let dots = 0;
    let boxes = 0;
    let both = 0;
    let threw = 0;
    for (let i = 0; i < 800; i++) {
      const scene = genScene(r);
      const link = genLinkFor(r, scene);
      const { rectOf, pinRect } = installScene(v1(), scene);
      const kinds: string[] = [];
      const spy = (c: string, p: string): PinRect | null => {
        const got = pinRect(c, p);
        if (got) kinds.push(got.box ? 'box' : 'dot');
        return got;
      };
      const mine = asLink(structuredClone(link));
      const theirs = asLink(structuredClone(link));
      expectSameOutcomeAndTarget(
        { run: () => linkGeom(mine, rectOf, spy), target: mine },
        { run: () => v1().fn.linkGeom(theirs), target: theirs },
        `case ${i}`,
      );
      if ('threw' in outcome(() => linkGeom(asLink(structuredClone(link)), rectOf, pinRect)))
        threw++;
      if (kinds.includes('dot')) dots++;
      if (kinds.includes('box')) boxes++;
      if (kinds.length === 2) both++;
    }
    // The corpus must reach the pin branches, not only the side anchors.
    expect(dots).toBeGreaterThan(40);
    expect(boxes).toBeGreaterThan(40);
    expect(both).toBeGreaterThan(8);
    expect(threw).toBeGreaterThan(5);
  });
});

// Keep the shared comparison honest: the helper itself must be able to fail.
describe('the comparison', () => {
  it('notices a different side', () => {
    const { rectOf } = installScene(v1(), stage());
    const mine = asLink({ id: 'l1', a: 'a', b: 'b', dir: 'forward', as: 'left' });
    ensureSides(mine, rectOf);
    const theirs = asLink({ id: 'l1', a: 'a', b: 'b', dir: 'forward' });
    v1().fn.ensureSides(theirs);
    expect(() => expectSame(mine, theirs)).toThrow();
  });
});

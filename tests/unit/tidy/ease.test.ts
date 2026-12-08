// easeOutCubic against v1's animateCards, which computes the easing inline:
//   const t = dur ? Math.min(1, (now - t0) / dur) : 1;     (reference/v1.html, animateCards)
//   const e = 1 - Math.pow(1 - t, 3);
//   c.x = Math.round(a.x + (b.x - a.x) * e);
// Two checks: the expression itself at many t (exact, Object.is), and v1's
// real animateCards on the manual clock at chosen t, where one card moves from
// x = 0 to a target of 2^40, so its x shows e to about 12 digits.
import { describe, expect, it } from 'vitest';
import { makeRng, readyV1, shape, useHarness } from './helpers';
import { easeOutCubic } from './subject';

/** v1's expression, copied from animateCards. */
const v1Ease = (t: number): number => 1 - Math.pow(1 - t, 3);

describe('easeOutCubic: v1’s expression', () => {
  it('is 1 - (1 - t)^3 at the end points and the middle', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBe(0.875);
  });

  it('is Math.pow-exact (not t*t*t) on 2000 random t in [0, 1]', () => {
    const rng = makeRng(31);
    for (let i = 0; i < 2000; i++) {
      const t = rng.next();
      expect(shape(easeOutCubic(t)), `t = ${t}`).toBe(shape(v1Ease(t)));
    }
  });

  it('matches on t outside [0, 1] and on special numbers (v1 clamps t above 1 only; the function itself does not)', () => {
    const rng = makeRng(32);
    const special = [
      -0,
      0,
      1,
      -1,
      2,
      3,
      -2,
      0.1,
      0.25,
      0.9,
      1 / 3,
      16 / 380,
      1 - 1e-16,
      1e-300,
      -1e-300,
      Number.MAX_VALUE,
      -Number.MAX_VALUE,
      Number.MIN_VALUE,
      Infinity,
      -Infinity,
      Number.NaN,
    ];
    for (const t of special) expect(shape(easeOutCubic(t)), `t = ${t}`).toBe(shape(v1Ease(t)));
    for (let i = 0; i < 500; i++) {
      const t = (rng.next() - 0.5) * 8;
      expect(shape(easeOutCubic(t)), `t = ${t}`).toBe(shape(v1Ease(t)));
    }
  });

  it('is an ease-out on [0, 1]: from 0 to 1, rising, never below the straight line, never above 1', () => {
    let last = -Infinity;
    for (let i = 0; i <= 1000; i++) {
      const t = i / 1000;
      const e = easeOutCubic(t);
      expect(e).toBeGreaterThanOrEqual(last);
      expect(e).toBeGreaterThanOrEqual(t);
      expect(e).toBeLessThanOrEqual(1);
      last = e;
    }
  });
});

const hx = useHarness();
const FAR = 2 ** 40;

/**
 * Starts v1's animateCards for one card (from x = 0 to FAR) with the
 * performance clock arranged so that the first frame, 16 ms later, sees
 * progress `t` (any number; v1 clamps it above 1 only). Returns the card's x
 * after that frame and the t v1 computed.
 */
async function v1Frame(t: number): Promise<{ x: number; y: number; seen: number }> {
  const { v1 } = hx();
  const win = v1.window as unknown as { performance: { now(): number } };
  const realPerformance = win.performance;
  readyV1(v1, false);
  v1.set(
    'state',
    v1.toV1Realm({ cards: [{ id: 'c', x: 0, y: 0 }], links: [], frames: [], seq: 0 }),
  );
  const frameAt = v1.now() + 16;
  const t0 = frameAt - t * 380;
  win.performance = { now: () => t0 };
  const target = v1.toV1Realm(new Map([['c', { x: FAR, y: -FAR }]]));
  let done = 0;
  v1.fn.animateCards(target, () => {
    done += 1;
  });
  await v1.advance(16);
  const card = (v1.get('state') as { cards: { x: number; y: number }[] }).cards[0] as {
    x: number;
    y: number;
  };
  const out = { x: card.x, y: card.y, seen: Math.min(1, (frameAt - t0) / 380) };
  // Let the animation run out (t = 1 after at most 570 ms).
  await v1.advance(1000);
  win.performance = realPerformance;
  expect(done, 'the animation ended').toBe(1);
  expect(card.x).toBe(FAR);
  return out;
}

describe('easeOutCubic: against v1’s animateCards frames', () => {
  const ts = [
    0,
    1e-9,
    16 / 380,
    0.05,
    0.1,
    0.2,
    1 / 3,
    0.45,
    0.5,
    0.62,
    0.75,
    0.9,
    0.99,
    0.999999,
    1,
    1.5,
  ];

  it.each(ts)('a frame at t = %f moves the card by e = easeOutCubic(t)', async (t) => {
    const frame = await v1Frame(t);
    const e = easeOutCubic(frame.seen);
    expect(shape([frame.x, frame.y])).toBe(
      shape([Math.round(0 + FAR * e), Math.round(0 + -FAR * e)]),
    );
  });

  it('on 60 random t in [-0.5, 1] (v1 does not clamp below 0)', async () => {
    const rng = makeRng(33);
    for (let i = 0; i < 60; i++) {
      const t = rng.next() * 1.5 - 0.5;
      const frame = await v1Frame(t);
      const e = easeOutCubic(frame.seen);
      expect(shape(frame.x), `t = ${t}`).toBe(shape(Math.round(FAR * e)));
    }
  }, 60_000);

  it('with reduced motion v1 jumps to the end: t = 1, e = 1', async () => {
    const { v1 } = hx();
    readyV1(v1, true);
    v1.set(
      'state',
      v1.toV1Realm({ cards: [{ id: 'c', x: 7, y: 8 }], links: [], frames: [], seq: 0 }),
    );
    v1.fn.animateCards(v1.toV1Realm(new Map([['c', { x: 100, y: 200 }]])), () => undefined);
    await v1.advance(16);
    const card = (v1.get('state') as { cards: { x: number; y: number }[] }).cards[0];
    expect([card?.x, card?.y]).toEqual([100, 200]);
    expect(easeOutCubic(1)).toBe(1);
  });
});

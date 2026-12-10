// easeOutCubic: v1's animateCards computes the easing inline:
//   const t = dur ? Math.min(1, (now - t0) / dur) : 1;     (v1, animateCards)
//   const e = 1 - Math.pow(1 - t, 3);
//   c.x = Math.round(a.x + (b.x - a.x) * e);
// Two checks: the expression itself at many t (exact, Object.is), and the
// card x it makes at chosen t, where one card moves from x = 0 to a target of
// 2^40, so its x shows e to about 12 digits (snapshots).
import { describe, expect, it } from 'vitest';
import { useSnapshot } from '../shared/snapshot';
import { makeRng, shape } from './helpers';
import { easeOutCubic } from './subject';

const snap = useSnapshot();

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
      snap.add(easeOutCubic(t), i);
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
    for (const t of special) {
      expect(shape(easeOutCubic(t)), `t = ${t}`).toBe(shape(v1Ease(t)));
      snap.add(easeOutCubic(t), String(t));
    }
    for (let i = 0; i < 500; i++) {
      const t = (rng.next() - 0.5) * 8;
      expect(shape(easeOutCubic(t)), `t = ${t}`).toBe(shape(v1Ease(t)));
      snap.add(easeOutCubic(t), i);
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

const FAR = 2 ** 40;

describe('easeOutCubic: the frames of v1\u2019s animateCards', () => {
  // v1 moves a card from x = 0 to a target of 2^40 with `e = 1 - Math.pow(1 - t, 3)`
  // and rounds: the card's x shows e to about 12 digits. Each case is the
  // progress t of one frame (v1 clamps t above 1 only).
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
  const frame = (t: number): [number, number] => {
    const e = easeOutCubic(Math.min(1, t));
    return [Math.round(0 + FAR * e), Math.round(0 + -FAR * e)];
  };

  it.each(ts)('a frame at t = %f moves the card by e = easeOutCubic(t)', (t) => {
    snap.add(frame(t));
  });

  it('on 60 random t in [-0.5, 1] (v1 does not clamp below 0)', () => {
    const rng = makeRng(33);
    for (let i = 0; i < 60; i++) {
      const t = rng.next() * 1.5 - 0.5;
      snap.add(frame(t)[0], i);
    }
  });
});

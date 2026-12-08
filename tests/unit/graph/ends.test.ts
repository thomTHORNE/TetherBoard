// sameEnds against v1. sameEnds is closure-free (v1-map: pure), so the oracle
// is called directly with the same arguments.
//
// v1 callers: addLink (refuses a link whose ends and pins already exist) and
// the end-handle drag (same check against every other link). Both pass
// string ids and pin ids that are a string, `undefined` (a link with no `am`
// key, or a drop that landed on no pin) or, from a hand-edited board, odd
// values; `(x || null)` folds '' and undefined into null.
import { describe, expect, it } from 'vitest';
import type { Link } from '../../../src/schema/types';
import { sameEnds } from './subject';
import { errorName, makeRng, shape, useV1 } from './helpers';

const v1 = useV1();

type Outcome = { ok: unknown; shape: string } | { threw: string };
const outcomeOf = (run: () => unknown): Outcome => {
  try {
    const value = run();
    return { ok: value, shape: shape(value) };
  } catch (e) {
    return { threw: errorName(e) };
  }
};

/** Same arguments to v1 and the new function (argument count included). */
function diff(args: unknown[], label?: string): unknown {
  const want = outcomeOf(() => v1().fn.sameEnds(...args));
  const got = outcomeOf(() => (sameEnds as (...a: unknown[]) => unknown)(...args));
  expect(got, label ?? shape(args)).toEqual(want);
  return 'ok' in got ? got.ok : got;
}

/** A link with only the given keys, in the given order. */
const link = (a: unknown, b: unknown, am?: unknown, bm?: unknown, keys = 'ab'): Link => {
  const l: Record<string, unknown> = { id: 'l1', a, b, dir: 'forward' };
  if (keys.includes('m')) {
    l.am = am;
    l.bm = bm;
  }
  return l as unknown as Link;
};

describe('sameEnds: ends and direction', () => {
  const l = link('x', 'y');

  it('matches the same ends in the same direction', () => {
    expect(diff([l, 'x', 'y'])).toBe(true);
  });

  it('matches the same ends in the other direction', () => {
    expect(diff([l, 'y', 'x'])).toBe(true);
  });

  it('does not match when either end differs', () => {
    expect(diff([l, 'x', 'z'])).toBe(false);
    expect(diff([l, 'z', 'y'])).toBe(false);
    expect(diff([l, 'y', 'z'])).toBe(false);
    expect(diff([l, 'z', 'x'])).toBe(false);
    expect(diff([l, 'z', 'w'])).toBe(false);
    expect(diff([l, 'x', 'x'])).toBe(false);
    expect(diff([l, 'y', 'y'])).toBe(false);
  });

  it('compares ends strictly: case, spaces and types matter', () => {
    expect(diff([l, 'X', 'y'])).toBe(false);
    expect(diff([l, 'x ', 'y'])).toBe(false);
    expect(diff([link(1, 2), '1', '2'])).toBe(false);
    expect(diff([link(1, 2), 1, 2])).toBe(true);
    expect(diff([link(NaN, 'y'), NaN, 'y'])).toBe(false);
  });

  it('matches a self-link with itself, and only that', () => {
    const self = link('x', 'x');
    expect(diff([self, 'x', 'x'])).toBe(true);
    expect(diff([self, 'x', 'y'])).toBe(false);
    expect(diff([self, 'y', 'x'])).toBe(false);
  });

  it('missing ends are undefined and compare as such', () => {
    const noEnds = { id: 'l1', dir: 'forward' } as unknown as Link;
    expect(diff([noEnds, undefined, undefined])).toBe(true);
    expect(diff([noEnds, 'x', undefined])).toBe(false);
    expect(diff([noEnds])).toBe(true); // no arguments at all
    expect(diff([link('x', null), 'x', null])).toBe(true);
    expect(diff([link('x', null), 'x', undefined])).toBe(false);
  });

  it('ignores dir, id, sides and label', () => {
    for (const dir of ['forward', 'both', 'none', undefined, 'odd']) {
      const withExtras = { id: 'other', a: 'x', b: 'y', dir, as: 'top', bs: 'left', label: 'q' };
      expect(diff([withExtras, 'x', 'y'])).toBe(true);
      expect(diff([withExtras, 'y', 'x'])).toBe(true);
    }
  });
});

describe('sameEnds: pin ids, the (x || null) normalisation', () => {
  // '' and undefined (and any falsy value) count as "no pin", like null.
  const NO_PIN = [undefined, null, ''];

  it('treats undefined, null and "" as the same: no pin', () => {
    for (const stored of NO_PIN)
      for (const given of NO_PIN) {
        expect(
          diff([link('x', 'y', stored, stored, 'abm'), 'x', 'y', given, given]),
          `${String(stored)} vs ${String(given)}`,
        ).toBe(true);
        expect(diff([link('x', 'y', stored, stored, 'abm'), 'y', 'x', given, given])).toBe(true);
      }
  });

  it('a link with no am/bm key matches a call with no pins', () => {
    const l = link('x', 'y');
    expect(diff([l, 'x', 'y'])).toBe(true);
    expect(diff([l, 'x', 'y', undefined, undefined])).toBe(true);
    expect(diff([l, 'x', 'y', null, null])).toBe(true);
    expect(diff([l, 'x', 'y', '', ''])).toBe(true);
    expect(diff([l, 'x', 'y', null])).toBe(true);
    expect(diff([l, 'y', 'x', '', undefined])).toBe(true);
  });

  it('a pin id differs from no pin, either way round', () => {
    const noPin = link('x', 'y');
    const pinned = link('x', 'y', 'p1', 'p2', 'abm');
    expect(diff([noPin, 'x', 'y', 'p1', 'p2'])).toBe(false);
    expect(diff([noPin, 'x', 'y', 'p1', undefined])).toBe(false);
    expect(diff([noPin, 'x', 'y', undefined, 'p2'])).toBe(false);
    expect(diff([pinned, 'x', 'y'])).toBe(false);
    expect(diff([pinned, 'x', 'y', null, 'p2'])).toBe(false);
    expect(diff([pinned, 'x', 'y', 'p1', ''])).toBe(false);
    expect(diff([pinned, 'x', 'y', 'p1', 'p2'])).toBe(true);
  });

  it('pins follow their card when the direction is flipped', () => {
    const pinned = link('x', 'y', 'p1', 'p2', 'abm');
    expect(diff([pinned, 'y', 'x', 'p2', 'p1'])).toBe(true);
    // Same pins, not swapped: a different pair of ends.
    expect(diff([pinned, 'y', 'x', 'p1', 'p2'])).toBe(false);
    expect(diff([pinned, 'x', 'y', 'p2', 'p1'])).toBe(false);
  });

  it('a pin on one end only, in either direction', () => {
    const am = link('x', 'y', 'p1', undefined, 'abm');
    expect(diff([am, 'x', 'y', 'p1', undefined])).toBe(true);
    expect(diff([am, 'y', 'x', undefined, 'p1'])).toBe(true);
    expect(diff([am, 'y', 'x', 'p1', undefined])).toBe(false);
    expect(diff([am, 'x', 'y', undefined, 'p1'])).toBe(false);
    const bm = link('x', 'y', undefined, 'p2', 'abm');
    expect(diff([bm, 'x', 'y', undefined, 'p2'])).toBe(true);
    expect(diff([bm, 'y', 'x', 'p2', ''])).toBe(true);
    expect(diff([bm, 'y', 'x', '', 'p2'])).toBe(false);
  });

  it('pins on a self-link: each end keeps its own pin', () => {
    const self = link('x', 'x', 'p1', null, 'abm');
    expect(diff([self, 'x', 'x', 'p1', null])).toBe(true);
    expect(diff([self, 'x', 'x', null, 'p1'])).toBe(true); // by the flipped branch
    expect(diff([self, 'x', 'x', 'p1', 'p1'])).toBe(false);
    expect(diff([self, 'x', 'x', 'p2', null])).toBe(false);
    expect(diff([self, 'x', 'x'])).toBe(false);
  });

  it('compares pin ids strictly after the folding', () => {
    const pinned = link('x', 'y', 'p1', 'p2', 'abm');
    expect(diff([pinned, 'x', 'y', 'P1', 'p2'])).toBe(false);
    expect(diff([pinned, 'x', 'y', 'p1 ', 'p2'])).toBe(false);
    // Falsy non-null values all fold to null; truthy ones are compared as they are.
    for (const falsy of [0, false, NaN, 0n]) {
      expect(diff([link('x', 'y', falsy, falsy, 'abm'), 'x', 'y'])).toBe(true);
      expect(diff([link('x', 'y', falsy, falsy, 'abm'), 'x', 'y', '', null])).toBe(true);
      expect(diff([link('x', 'y'), 'x', 'y', falsy, falsy])).toBe(true);
    }
    expect(diff([link('x', 'y', 1, 2, 'abm'), 'x', 'y', 1, 2])).toBe(true);
    expect(diff([link('x', 'y', 1, 2, 'abm'), 'x', 'y', '1', '2'])).toBe(false);
    expect(diff([link('x', 'y', true, true, 'abm'), 'x', 'y', true, true])).toBe(true);
    const o = {};
    expect(diff([link('x', 'y', o, o, 'abm'), 'x', 'y', o, o])).toBe(true);
    expect(diff([link('x', 'y', o, o, 'abm'), 'x', 'y', {}, {}])).toBe(false);
  });

  it('a first-direction match needs both pins and both ends', () => {
    // Each clause of the first condition is decisive on its own.
    const pinned = link('x', 'y', 'p1', 'p2', 'abm');
    expect(diff([pinned, 'x', 'y', 'p1', 'p2'])).toBe(true);
    expect(diff([pinned, 'z', 'y', 'p1', 'p2'])).toBe(false);
    expect(diff([pinned, 'x', 'z', 'p1', 'p2'])).toBe(false);
    expect(diff([pinned, 'x', 'y', 'pz', 'p2'])).toBe(false);
    expect(diff([pinned, 'x', 'y', 'p1', 'pz'])).toBe(false);
    // And of the flipped one.
    expect(diff([pinned, 'y', 'x', 'p2', 'p1'])).toBe(true);
    expect(diff([pinned, 'z', 'x', 'p2', 'p1'])).toBe(false);
    expect(diff([pinned, 'y', 'z', 'p2', 'p1'])).toBe(false);
    expect(diff([pinned, 'y', 'x', 'pz', 'p1'])).toBe(false);
    expect(diff([pinned, 'y', 'x', 'p2', 'pz'])).toBe(false);
  });

  it('two pins of one card are different ends (the duplicate check in addLink)', () => {
    const l = link('x', 'y', 'p1', undefined, 'abm');
    expect(diff([l, 'x', 'y', 'p2', undefined])).toBe(false);
    expect(diff([l, 'x', 'y', undefined, undefined])).toBe(false);
  });
});

describe('sameEnds: result type and errors', () => {
  it('always returns a boolean', () => {
    for (const args of [
      [link('x', 'y'), 'x', 'y'],
      [link('x', 'y'), 'q', 'r'],
      [link('x', 'y', 'p', 'q', 'abm'), 'y', 'x', 'q', 'p'],
      [link('x', 'y', 'p', 'q', 'abm'), 'y', 'x', 'p', 'q'],
    ]) {
      expect(typeof (sameEnds as (...a: unknown[]) => unknown)(...args)).toBe('boolean');
    }
  });

  it('throws a TypeError when the link is null or undefined', () => {
    for (const bad of [null, undefined]) {
      expect(diff([bad, 'x', 'y'])).toEqual({ threw: 'TypeError' });
    }
  });

  it('a non-object link has no ends: only undefined arguments match it', () => {
    for (const odd of [0, 1, '', 'xy', true, NaN]) {
      expect(diff([odd, undefined, undefined])).toBe(true);
      expect(diff([odd, 'x', 'y'])).toBe(false);
    }
  });

  it('does not change the link', () => {
    const l = Object.freeze(link('x', 'y', 'p1', '', 'abm'));
    const before = shape(l);
    sameEnds(l, 'y', 'x', null, 'p1');
    sameEnds(l, 'x', 'y', 'p1', undefined);
    expect(shape(l)).toBe(before);
  });
});

describe('sameEnds: properties', () => {
  const PINS: readonly unknown[] = [undefined, null, '', 'p1', 'p2'];
  const CARDS = ['x', 'y'];

  it('a link matches its own ends, as stored, in both directions', () => {
    for (const a of CARDS)
      for (const b of CARDS)
        for (const am of PINS)
          for (const bm of PINS) {
            const l = link(a, b, am, bm, 'abm');
            expect(sameEnds(l, a, b, am as string, bm as string)).toBe(true);
            expect(sameEnds(l, b, a, bm as string, am as string)).toBe(true);
          }
  });

  it('swapping the two ends together with their pins never changes the answer', () => {
    const r = makeRng(5);
    for (let i = 0; i < 500; i++) {
      const l = link(r.pick(CARDS), r.pick(CARDS), r.pick(PINS), r.pick(PINS), 'abm');
      const [a, b] = [r.pick(CARDS), r.pick(CARDS)];
      const [am, bm] = [r.pick(PINS) as string, r.pick(PINS) as string];
      expect(sameEnds(l, a, b, am, bm), `case ${i}`).toBe(sameEnds(l, b, a, bm, am));
    }
  });

  it('is symmetric: l matches the ends of m exactly when m matches the ends of l', () => {
    for (const a of CARDS)
      for (const b of CARDS)
        for (const am of PINS)
          for (const bm of PINS)
            for (const c of CARDS)
              for (const d of CARDS)
                for (const cm of PINS)
                  for (const dm of PINS) {
                    const l = link(a, b, am, bm, 'abm');
                    const m = link(c, d, cm, dm, 'abm');
                    expect(sameEnds(l, c, d, cm as string, dm as string)).toBe(
                      sameEnds(m, a, b, am as string, bm as string),
                    );
                  }
  });
});

describe('sameEnds: exhaustive grid against v1', () => {
  // 2 cards x 2 cards x 5 pin values squared, for the link and for the call:
  // 10,000 pairs, each compared with v1's answer.
  const PINS: readonly unknown[] = [undefined, null, '', 'p1', 'p2'];
  const CARDS = ['x', 'y'];

  it('answers like v1 for every combination of ends and pins', () => {
    const f = v1().fn.sameEnds as (...a: unknown[]) => unknown;
    const bad: string[] = [];
    let trues = 0;
    for (const a of CARDS)
      for (const b of CARDS)
        for (const am of PINS)
          for (const bm of PINS) {
            const l = link(a, b, am, bm, 'abm');
            for (const c of CARDS)
              for (const d of CARDS)
                for (const cm of PINS)
                  for (const dm of PINS) {
                    const got = (sameEnds as (...a: unknown[]) => unknown)(l, c, d, cm, dm);
                    const want = f(l, c, d, cm, dm);
                    if (got !== want) bad.push(shape([l, c, d, cm, dm]));
                    if (want === true) trues++;
                  }
          }
    expect(bad).toEqual([]);
    // Both answers occur often, so the grid does not pass by luck.
    expect(trues).toBeGreaterThan(500);
    expect(trues).toBeLessThan(9500);
  });
});

describe('sameEnds: 500 seeded random calls', () => {
  const ENDS: readonly unknown[] = ['x', 'y', 'z', undefined, null, '', 1];
  const PINS: readonly unknown[] = [undefined, null, '', 'p1', 'p2', 0, false, NaN, 'P1', 1];

  it('answer like v1', () => {
    const r = makeRng(31337);
    const seen = { t: 0, f: 0, flipped: 0 };
    for (let i = 0; i < 500; i++) {
      const keys = r.chance(0.7) ? 'abm' : 'ab';
      const a = r.pick(ENDS);
      const b = r.chance(0.2) ? a : r.pick(ENDS);
      const am = r.pick(PINS);
      const bm = r.pick(PINS);
      const l = link(a, b, am, bm, keys);
      // Half of the calls are built to match, in a random direction.
      const match = r.chance(0.5);
      const flip = r.chance(0.5);
      let args: unknown[] = [l, a, b, am, bm];
      if (!match) args[r.pick([1, 2, 3, 4])] = r.pick([...ENDS, ...PINS]);
      else if (flip) args = [l, b, a, bm, am];
      if (r.chance(0.15)) args = args.slice(0, r.int(5)); // fewer arguments
      if (r.chance(0.1)) args = [l, ...args.slice(1, 3)]; // no pins at all
      const res = diff(args, `case ${i}`);
      if (res === true) seen.t++;
      else seen.f++;
      if (res === true && flip && a !== b) seen.flipped++;
    }
    expect(seen.t).toBeGreaterThan(50);
    expect(seen.f).toBeGreaterThan(50);
    expect(seen.flipped).toBeGreaterThan(20);
  });
});

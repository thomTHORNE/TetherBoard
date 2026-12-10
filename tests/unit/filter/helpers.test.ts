// Self-tests of the comparison helpers, the scene and the generator: they must
// be able to fail, and the scene must hand each function the arguments it is
// asked to.
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { card, errorName, genScene, keysOf, outcome, runScene, shape, tag } from './helpers';

describe('shape and outcome', () => {
  it('shape tells -0 from 0, NaN from null, and notices key order, undefined keys and holes', () => {
    expect(shape(-0)).not.toBe(shape(0));
    expect(shape(NaN)).not.toBe(shape(null));
    expect(shape({ a: 1, b: 2 })).not.toBe(shape({ b: 2, a: 1 }));
    expect(shape({ a: 1, b: undefined })).not.toBe(shape({ a: 1 }));
    expect(shape([1, , 3])).not.toBe(shape([1, undefined, 3]));
  });

  it('outcome tells a returned value from an error, and one error name from another', () => {
    const value = outcome(() => []);
    const threw = outcome(() => {
      throw new TypeError('x');
    });
    const threwOther = outcome(() => {
      throw new RangeError('x');
    });
    expect(value).toEqual({ ok: [] });
    expect(threw).toEqual({ threw: 'TypeError' });
    expect(threwOther).toEqual({ threw: 'RangeError' });
    const threwAgain = outcome(() => {
      throw new TypeError('another message');
    });
    expect(threwAgain).toEqual(threw);
  });

  it('reads an error name across realms (a TypeError of another realm is not an Error here)', () => {
    const foreign = vm.runInNewContext('try { null.x } catch (e) { e }') as unknown;
    expect(foreign instanceof Error).toBe(false);
    expect(errorName(foreign)).toBe('TypeError');
    expect(
      outcome(() => {
        throw foreign;
      }),
    ).toEqual(
      outcome(() => {
        throw new TypeError('other text');
      }),
    );
  });
});

describe('the scene', () => {
  it('gives each function the cards, the active keys and the box text it is asked to', () => {
    const cards = [card([tag('custom', 'a')], { num: 1 }), card([tag('type', 'Goal')], { num: 2 })];
    const run = runScene({ cards, keys: keysOf('custom:a'), input: ' #2 ' });
    expect(run.matchesFilter(cards[0])).toEqual({ ok: true });
    expect(run.matchesFilter(cards[1])).toEqual({ ok: false });
    expect((run.boardTags() as { ok: unknown[] }).ok).toHaveLength(2);
    // '#2' searches labels: none contains it.
    expect((run.filterOptions() as { ok: unknown[] }).ok).toHaveLength(0);
    expect((run.numQuery() as { ok: { card: unknown } }).ok.card).toBe(cards[1]);
  });

  it('keeps one scene apart from the next', () => {
    const first = runScene({
      cards: [card([tag('custom', 'a')])],
      keys: keysOf('custom:a'),
      input: 'a',
    });
    const second = runScene({ cards: [], keys: new Set(), input: '' });
    expect((first.boardTags() as { ok: unknown[] }).ok).toHaveLength(1);
    expect(second.boardTags()).toEqual({ ok: [] });
    expect(second.numQuery()).toEqual({ ok: null });
  });

  it('answers differently for different scenes', () => {
    const a = runScene({ cards: [card([tag('custom', 'a')])], keys: new Set(), input: '' });
    const b = runScene({ cards: [card([tag('custom', 'b')])], keys: new Set(), input: '' });
    expect(shape(a.boardTags())).not.toBe(shape(b.boardTags()));
  });
});

describe('the generator', () => {
  it('is reproducible: the same seed gives the same scene', () => {
    for (const seed of [1, 2, 17, 300]) {
      const one = genScene(seed);
      const two = genScene(seed);
      expect(shape(one.cards)).toBe(shape(two.cards));
      expect([...one.keys]).toEqual([...two.keys]);
      expect(one.input).toBe(two.input);
    }
  });

  it('is varied: different seeds give different scenes', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 50; seed++) seen.add(shape(genScene(seed).cards));
    expect(seen.size).toBeGreaterThan(40);
  });

  it('covers the messy cases the comparison is meant to reach', () => {
    let empty = 0;
    let badTags = 0;
    let badLabel = 0;
    let blank = 0;
    let dupNum = 0;
    let badNum = 0;
    let badMarks = 0;
    let stale = 0;
    let pinQuery = 0;
    let numberQuery = 0;
    let padded = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const { cards, keys, input } = genScene(seed);
      if (cards.length === 0) empty++;
      const nums: unknown[] = [];
      const own = new Set<string>();
      for (const c of cards) {
        const o = c as { tags?: unknown; num?: unknown; marks?: unknown } | null;
        if (!o || !Array.isArray(o.tags)) {
          badTags++;
          continue;
        }
        for (const t of o.tags as { prop?: unknown; label?: unknown }[]) {
          if (typeof t.label !== 'string') badLabel++;
          else {
            if (!t.label.trim()) blank++;
            own.add(`${String(t.prop)}:${t.label.trim().toLowerCase()}`);
          }
        }
        if (typeof o.num !== 'number') badNum++;
        else nums.push(o.num);
        if (o.marks !== undefined && !Array.isArray(o.marks)) badMarks++;
      }
      if (new Set(nums).size < nums.length) dupNum++;
      if ([...keys].some((k) => !own.has(k))) stale++;
      if (/^#?\d+\.\d+$/.test(input.trim())) pinQuery++;
      if (/^#?\d+$/.test(input.trim())) numberQuery++;
      if (input !== input.trim() && input.trim() !== '') padded++;
    }
    for (const [name, n] of Object.entries({
      empty,
      badTags,
      badLabel,
      blank,
      dupNum,
      badNum,
      badMarks,
      stale,
      pinQuery,
      numberQuery,
      padded,
    })) {
      expect(n, name).toBeGreaterThan(3);
    }
  });
});

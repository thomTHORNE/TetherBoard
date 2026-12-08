// Self-tests of the comparison helpers, the v1 scene setup and the generator:
// they must be able to fail, work across the oracle's realm, and give v1 the
// state the differential tests think they gave it.
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  card,
  comparable,
  errorName,
  genScene,
  installScene,
  keysOf,
  outcome,
  runBoth,
  shape,
  tag,
  useV1,
} from './helpers';

const v1 = useV1();

describe('shape and comparable', () => {
  it('tell -0 from 0, NaN from null, and notice key order, undefined keys and holes', () => {
    expect(shape(-0)).not.toBe(shape(0));
    expect(shape(NaN)).not.toBe(shape(null));
    expect(shape({ a: 1, b: 2 })).not.toBe(shape({ b: 2, a: 1 }));
    expect(shape({ a: 1, b: undefined })).not.toBe(shape({ a: 1 }));
    expect(shape([1, , 3])).not.toBe(shape([1, undefined, 3]));
  });

  it('tell a returned value from an error, and one error name from another', () => {
    const value = outcome(() => []);
    const threw = outcome(() => {
      throw new TypeError('x');
    });
    const threwOther = outcome(() => {
      throw new RangeError('x');
    });
    expect(comparable(value)).not.toBe(comparable(threw));
    expect(comparable(threw)).not.toBe(comparable(threwOther));
    const threwAgain = outcome(() => {
      throw new TypeError('another message');
    });
    expect(comparable(threw)).toBe(comparable(threwAgain));
  });

  it('reads an error name across realms (an oracle TypeError is not an Error here)', () => {
    const foreign = vm.runInNewContext('try { null.x } catch (e) { e }') as unknown;
    expect(foreign instanceof Error).toBe(false);
    expect(errorName(foreign)).toBe('TypeError');
    expect(
      comparable(
        outcome(() => {
          throw foreign;
        }),
      ),
    ).toBe(
      comparable(
        outcome(() => {
          throw new TypeError('other text');
        }),
      ),
    );
  });
});

describe('the v1 scene', () => {
  it('gives v1 the cards, the active keys and the box text it is asked to', () => {
    const o = v1();
    const cards = [card([tag('custom', 'a')], { num: 1 }), card([tag('type', 'Goal')], { num: 2 })];
    const text = installScene(o, { cards, keys: keysOf('custom:a'), input: ' #2 ' });
    expect(text).toBe(' #2 ');
    expect((o.get('state') as { cards: unknown }).cards).toBe(cards);
    expect([...(o.get('filterKeys') as Set<string>)]).toEqual(['custom:a']);
    expect(o.fn.matchesFilter(cards[0])).toBe(true);
    expect(o.fn.matchesFilter(cards[1])).toBe(false);
    expect((o.fn.boardTags() as unknown[]).length).toBe(2);
    // '#2' searches labels: none contains it.
    expect((o.fn.filterOptions() as unknown[]).length).toBe(0);
    expect((o.fn.numQuery() as { card: unknown }).card).toBe(cards[1]);
  });

  it('keeps the box text exactly, tab and no-break space included', () => {
    for (const text of ['\t#2\t', ' #2 ', ' ', '']) {
      const holds = installScene(v1(), { cards: [], keys: new Set(), input: text });
      expect(holds).toBe(text);
    }
  });

  it('replaces the previous scene completely', () => {
    const o = v1();
    installScene(o, { cards: [card([tag('custom', 'a')])], keys: keysOf('custom:a'), input: 'a' });
    installScene(o, { cards: [], keys: new Set(), input: '' });
    expect(o.fn.boardTags()).toEqual([]);
    expect(o.fn.numQuery()).toBeNull();
  });

  it('runBoth can fail: a different answer from the new side shows as different text', () => {
    // No new module is involved here: compare v1's answers for two scenes.
    const a = runBoth(v1(), { cards: [card([tag('custom', 'a')])], keys: new Set(), input: '' });
    const first = a.boardTags().want;
    const b = runBoth(v1(), { cards: [card([tag('custom', 'b')])], keys: new Set(), input: '' });
    const second = b.boardTags().want;
    expect(comparable(first)).not.toBe(comparable(second));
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

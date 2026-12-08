// clean(): generated differential tests and properties.
//
// A few hundred messy boards from a fixed seed (a failure names the seed
// and the index, so it reproduces). Messy means: wrong types, missing and
// duplicate ids, duplicate numbers, dangling links, pins out of range,
// non-array containers, items that are not objects, frozen inputs.
import { describe, expect, it } from 'vitest';
import { clean as cleanImpl } from '../../../src/schema/clean';
import {
  canon,
  compareClean,
  genBoard,
  isSecondPassStable,
  makeRng,
  shape,
  useV1,
} from './helpers';

// Typed loosely on purpose: the tests feed it messy input and read the result
// as plain data.
const clean: (src: unknown) => unknown = cleanImpl;

const v1 = useV1();

const SEED = 20260101;
const COUNT = 600;

/** The corpus is the same in every test: board i comes from its own seed. */
function board(i: number): unknown {
  return genBoard(makeRng(SEED + i * 7919));
}

const indices = Array.from({ length: COUNT }, (_, i) => i);

type Out = {
  cards: Record<string, unknown>[];
  seq: number;
  frames: Record<string, unknown>[];
  links: Record<string, unknown>[];
};

describe(`generated boards (seed ${SEED}, ${COUNT} boards)`, () => {
  it('clean() matches v1 exactly, on plain and on deep-frozen inputs, and never mutates', () => {
    for (const i of indices) {
      const input = board(i);
      try {
        compareClean(clean, v1().fn.clean, input, i % 3 === 0);
      } catch (e) {
        throw new Error(`board ${i} (seed ${SEED + i * 7919}): ${(e as Error).message}`, {
          cause: e,
        });
      }
    }
  });

  it('the corpus reaches the interesting branches (the generator is not vacuous)', () => {
    const stats: Record<string, number> = {};
    const hit = (k: string): void => {
      stats[k] = (stats[k] ?? 0) + 1;
    };
    for (const i of indices) {
      const input = board(i) as Record<string, unknown> | null | undefined;
      const out = v1().fn.clean(structuredClone(input)) as Out;
      const text = shape(out);
      if (text.includes('-0')) hit('negative zero in the result');
      if (input && typeof input === 'object' && !Array.isArray(input)) {
        for (const k of ['cards', 'links', 'frames'] as const) {
          const v = input[k];
          if (v !== undefined && !Array.isArray(v)) hit(`${k} not an array`);
        }
        const inCards: readonly unknown[] = Array.isArray(input.cards) ? input.cards : [];
        const idOf = (v: unknown): string | undefined =>
          v && typeof (v as { id?: unknown }).id === 'string'
            ? (v as { id: string }).id
            : undefined;
        if (inCards.length > out.cards.length) hit('cards dropped');
        const ids = inCards.map(idOf).filter((id) => id !== undefined);
        if (new Set(ids).size < ids.length) hit('duplicate card ids');
        if (Array.isArray(input.links) && input.links.length > out.links.length)
          hit('links dropped');
        if (Array.isArray(input.frames) && input.frames.length > out.frames.length)
          hit('frames dropped');
        for (const c of inCards) {
          const id = idOf(c);
          if (id === undefined) continue;
          const inTags: readonly unknown[] = Array.isArray((c as { tags?: unknown }).tags)
            ? (c as { tags: unknown[] }).tags
            : [];
          const valid = inTags.filter((t) => idOf(t) !== undefined);
          const kept = out.cards.find((o) => o.id === id)!;
          if (valid.length > (kept.tags as unknown[]).length) hit('second type tag dropped');
        }
      }
      for (const c of out.cards) {
        const ks = Object.keys(c);
        if (ks.includes('image') && ks.indexOf('num') > ks.indexOf('image'))
          hit('image card with num after mseq');
        if (ks.includes('image') && ks.indexOf('num') < ks.indexOf('image'))
          hit('image card with num before image');
        if (ks.includes('image') && (c.marks as unknown[]).length > 0) hit('image card with pins');
        if (Array.isArray(c.marks) && c.marks.some((m: { w?: number }) => m.w !== undefined))
          hit('pin with a box');
        if (
          Array.isArray(c.marks) &&
          c.marks.some((m: { x: number; w?: number }) => m.w !== undefined && m.x + m.w > 1)
        )
          hit('pin box past the edge');
        if (typeof c.w === 'number') hit('card w');
        if (c.h === 0) hit('card h rounded to 0');
        if ((c.tags as { prop: string }[]).some((t) => t.prop === 'type')) hit('type tag');
        if ((c.tags as { prop: string }[]).some((t) => t.prop === 'custom')) hit('custom tag');
      }
      if (out.frames.some((f) => (f.cards as unknown[]).length > 0)) hit('frame with members');
      if (out.frames.some((f) => f.w === 160 || f.h === 100)) hit('frame at minimum size');
      if (out.links.some((l) => 'am' in l || 'bm' in l)) hit('link to a pin');
      if (out.links.some((l) => 'label' in l)) hit('link with a label');
      if (out.links.some((l) => 'as' in l)) hit('link with a side');
      if (out.links.some((l) => l.dir === 'none')) hit('link dir none');
      if (out.links.some((l) => l.dir === 'forward')) hit('link dir forward');
    }
    const needed = [
      'negative zero in the result',
      'cards not an array',
      'links not an array',
      'frames not an array',
      'cards dropped',
      'duplicate card ids',
      'links dropped',
      'frames dropped',
      'second type tag dropped',
      'image card with num after mseq',
      'image card with num before image',
      'image card with pins',
      'pin with a box',
      'pin box past the edge',
      'card w',
      'card h rounded to 0',
      'type tag',
      'custom tag',
      'frame with members',
      'frame at minimum size',
      'link to a pin',
      'link with a label',
      'link with a side',
      'link dir none',
      'link dir forward',
    ];
    const missing = needed.filter((k) => (stats[k] ?? 0) < 5);
    expect(missing, JSON.stringify(stats)).toEqual([]);
  });
});

describe('properties of clean()', () => {
  it('idempotent as a value: clean(clean(x)) equals clean(x) up to key order', () => {
    // Excluded: inputs where v1's quirks make a second pass change values
    // (see isSecondPassStable).
    let checked = 0;
    for (const i of indices) {
      const input = board(i);
      const once = clean(structuredClone(input));
      if (!isSecondPassStable(input, once)) continue;
      const twice = clean(once);
      expect(canon(twice), `board ${i}`).toBe(canon(once));
      checked++;
    }
    expect(checked).toBeGreaterThan(COUNT / 2);
  });

  it('idempotent as text whenever num already sits before image', () => {
    // v1-quirk: for an image card that needed a number, the first clean puts
    // `num` last and the second puts it before `image`, so the text differs.
    // When no image card is affected the two passes are identical text.
    let same = 0;
    let moved = 0;
    for (const i of indices) {
      const input = board(i);
      const once = clean(structuredClone(input)) as Out;
      if (!isSecondPassStable(input, once)) continue;
      const numLast = once.cards.some((c) => {
        const ks = Object.keys(c);
        return ks.includes('image') && ks.indexOf('num') > ks.indexOf('image');
      });
      const a = JSON.stringify(once);
      const b = JSON.stringify(clean(once));
      if (numLast) {
        expect(b, `board ${i}`).not.toBe(a);
        moved++;
      } else {
        expect(b, `board ${i}`).toBe(a);
        same++;
      }
    }
    expect(same).toBeGreaterThan(100);
    expect(moved).toBeGreaterThan(5);
  });

  it('text settles after the second pass: clean^3 equals clean^2', () => {
    for (const i of indices) {
      const input = board(i);
      const once = clean(structuredClone(input));
      if (!isSecondPassStable(input, once)) continue;
      const two = clean(once);
      expect(JSON.stringify(clean(two)), `board ${i}`).toBe(JSON.stringify(two));
    }
  });

  it('v1 itself has these properties (the properties describe v1, not a wish)', () => {
    const f = v1().fn.clean as (s: unknown) => unknown;
    for (const i of indices) {
      const input = board(i);
      const once = f(structuredClone(input));
      if (!isSecondPassStable(input, once)) continue;
      expect(canon(f(once)), `board ${i}`).toBe(canon(once));
      const two = f(once);
      expect(JSON.stringify(f(two)), `board ${i}`).toBe(JSON.stringify(two));
    }
  });

  it('v1 quirks that break value idempotence: the raw-image width cap, and a tiny card h', () => {
    const input = { cards: [{ id: 'a', w: 1000, image: { asset: '' } }] };
    const once = clean(structuredClone(input)) as Out;
    const twice = clean(once) as Out;
    expect(once.cards[0]!.w).toBe(1000);
    expect(twice.cards[0]!.w).toBe(720);
    const f = v1().fn.clean as (s: unknown) => Out;
    expect(shape(twice)).toBe(shape(f(f(structuredClone(input)))));

    // h: 0.3 rounds to 0 and is kept; the next pass reads 0 as "no height".
    const tiny = { cards: [{ id: 'a', h: 0.3 }] };
    const first = clean(structuredClone(tiny)) as Out;
    expect(first.cards[0]!.h).toBe(0);
    expect('h' in (clean(first) as Out).cards[0]!).toBe(false);
    expect(shape(clean(first))).toBe(shape(f(f(structuredClone(tiny)))));
  });

  it('structure of every result: cards, seq, frames, links; numbers unique; references valid', () => {
    for (const i of indices) {
      const out = clean(structuredClone(board(i))) as Out;
      expect(Object.keys(out), `board ${i}`).toEqual(['cards', 'seq', 'frames', 'links']);
      // Beyond 2^53, ++seq no longer changes the value and numbers repeat.
      if (/e\+|Infinity/.test(shape(out))) continue;
      const nums = out.cards.map((c) => c.num as number);
      expect(new Set(nums).size, `board ${i}: card numbers are unique`).toBe(nums.length);
      for (const n of nums) {
        expect(Number.isInteger(n) || n === Infinity, `board ${i}: num ${n}`).toBe(true);
        expect(n).toBeGreaterThan(0);
        expect(out.seq).toBeGreaterThanOrEqual(n);
      }
      const ids = new Set(out.cards.map((c) => c.id));
      const claimed = out.frames.flatMap((f) => f.cards as string[]);
      expect(new Set(claimed).size, `board ${i}: a card is in one frame at most`).toBe(
        claimed.length,
      );
      for (const id of claimed) expect(ids.has(id)).toBe(true);
      for (const l of out.links) {
        expect(ids.has(l.a as string) && ids.has(l.b as string) && l.a !== l.b).toBe(true);
        expect(['forward', 'both', 'none']).toContain(l.dir);
      }
      for (const c of out.cards) {
        if (!c.image) {
          expect('marks' in c || 'mseq' in c).toBe(false);
          continue;
        }
        const marks = c.marks as { n: number; x: number; y: number }[];
        const ns = marks.map((m) => m.n);
        expect(new Set(ns).size, `board ${i}: pin numbers are unique`).toBe(ns.length);
        for (const m of marks) {
          expect(m.n).toBeGreaterThan(0);
          expect(c.mseq as number).toBeGreaterThanOrEqual(m.n);
          for (const v of [m.x, m.y]) {
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });

  it('is deterministic: the same input gives the same text every time', () => {
    for (const i of indices.slice(0, 100)) {
      const input = board(i);
      expect(shape(clean(structuredClone(input)))).toBe(shape(clean(structuredClone(input))));
    }
  });
});

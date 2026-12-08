// tidySnapshot against the `tidyUndo` v1's tidyBoard takes before it moves
// anything: `{ pos: [{ id, x, y }], links: [copy of each link] }`.
import { describe, expect, it } from 'vitest';
import { checkSnapshot } from './rig';
import { card, link, runV1Tidy, shape, useHarness, type Scene } from './helpers';
import { SIX, TWELVE } from './scenes';
import { tidySnapshot } from './subject';

const hx = useHarness();
type SnapCards = Parameters<typeof tidySnapshot>[0];
type SnapLinks = Parameters<typeof tidySnapshot>[1];

/** A board with the fields real links and cards carry, sides included. */
const REAL: Scene = {
  cards: [
    card('A', 600.5, 380, { title: 'Start', desc: 'd', done: false, tags: [], num: 1, w: 300 }),
    card('B', 100, 150, { title: 'Left', num: 2 }),
    card('C', 880, -120.25, { title: 'Right', num: 3, image: { asset: 'x', w: 10, h: 20 } }),
  ],
  links: [
    link('l1', 'A', 'B', { dir: 'forward', as: 'left', bs: 'right', label: 'first' }),
    link('l2', 'A', 'C', { dir: 'both', as: 'right', bs: 'left', am: 'p1', bm: 'p2' }),
    link('l3', 'C', 'B', { dir: 'none' }),
  ],
};

describe('tidySnapshot against v1', () => {
  it('real cards and links: positions only for cards, a copy of every link field', async () => {
    const run = await runV1Tidy(hx(), REAL, { sentinel: false });
    const snap = checkSnapshot(run, 'real');
    expect(Object.keys(snap)).toEqual(['pos', 'links']);
    expect(Object.keys(snap.pos[0] as object)).toEqual(['id', 'x', 'y']);
  });

  it('the e2e boards', async () => {
    checkSnapshot(await runV1Tidy(hx(), SIX, { sentinel: false }), 'six');
    checkSnapshot(await runV1Tidy(hx(), TWELVE, { sentinel: false }), 'twelve');
  });

  it('keeps the card order, duplicates included', async () => {
    const run = await runV1Tidy(hx(), {
      cards: [card('b', 5, 5), card('a', 1, 1), card('b', 9, 9), card('c', 3, 3)],
      links: [link('l', 'a', 'b')],
    });
    const snap = checkSnapshot(run, 'order');
    expect(snap.pos.map((p: { id: string }) => p.id)).toEqual(['b', 'a', 'b', 'c']);
  });

  it('keeps fractional and negative positions as they are (no rounding)', async () => {
    const run = await runV1Tidy(hx(), {
      cards: [card('a', -0.5, 2.25), card('b', 1e9, -1e-7)],
      links: [],
    });
    checkSnapshot(run, 'fractions');
  });

  it('a card without a position keeps its key, with the value undefined', async () => {
    const run = await runV1Tidy(hx(), {
      cards: [{ id: 'a' } as never, card('b', 5, 5)],
      links: [],
    });
    const snap = checkSnapshot(run, 'no x');
    expect(Object.keys(snap.pos[0] as object)).toEqual(['id', 'x', 'y']);
  });

  it('links with extra, undefined and odd fields are copied key for key', async () => {
    const run = await runV1Tidy(
      hx(),
      {
        cards: [card('a', 0, 0), card('b', 100, 0)],
        links: [
          link('l1', 'a', 'b', { label: undefined, zz: 1, as: null, n: [1, 2], o: { k: 'v' } }),
          link('l2', 'b', 'a', { dir: 'both', extra: true }),
        ],
      },
      { sentinel: false },
    );
    checkSnapshot(run, 'odd links');
  });

  it('no links: an empty list', async () => {
    const snap = checkSnapshot(
      await runV1Tidy(hx(), { cards: [card('a', 0, 0), card('b', 1, 1)], links: [] }),
      'none',
    );
    expect(snap.links).toEqual([]);
  });

  it('no cards: an empty snapshot (v1\u2019s body past its guard)', async () => {
    const run = await runV1Tidy(hx(), { cards: [], links: [] }, { spoofCount: true });
    const snap = checkSnapshot(run, 'empty');
    expect(snap).toEqual({ pos: [], links: [] });
  });
});

describe('tidySnapshot: what it promises', () => {
  const fresh = (): { cards: SnapCards; links: SnapLinks } => ({
    cards: [
      card('a', 1, 2, { title: 'A' }),
      card('b', 3, 4, { title: 'B' }),
    ] as unknown as SnapCards,
    links: [
      link('l1', 'a', 'b', { dir: 'forward', as: 'left' }),
      link('l2', 'b', 'a'),
    ] as unknown as SnapLinks,
  });

  it('copies every link: changing the originals afterwards does not change the snapshot, nor the other way round', () => {
    const { cards, links } = fresh();
    const snap = tidySnapshot(cards, links);
    const before = shape(snap);
    const raw = links as unknown as Record<string, unknown>[];
    (raw[0] as Record<string, unknown>).as = 'top';
    (raw[1] as Record<string, unknown>).label = 'new';
    expect(shape(snap)).toBe(before);
    (snap.links[0] as unknown as Record<string, unknown>).bs = 'bottom';
    expect((raw[0] as Record<string, unknown>).bs).toBeUndefined();
  });

  it('is shallow, like v1\u2019s spread: a nested value of a link is shared', () => {
    const { cards } = fresh();
    const nested = { k: 1 };
    const links = [link('l', 'a', 'b', { nested })] as unknown as SnapLinks;
    const snap = tidySnapshot(cards, links);
    expect((snap.links[0] as unknown as { nested: unknown }).nested).toBe(nested);
  });

  it('does not keep a card object: positions are new objects with id, x, y', () => {
    const { cards, links } = fresh();
    const snap = tidySnapshot(cards, links);
    expect(snap.pos).toEqual([
      { id: 'a', x: 1, y: 2 },
      { id: 'b', x: 3, y: 4 },
    ]);
    expect(snap.pos[0]).not.toBe(cards[0]);
  });

  it('two snapshots of the same board are equal and independent', () => {
    const { cards, links } = fresh();
    const a = tidySnapshot(cards, links);
    const b = tidySnapshot(cards, links);
    expect(shape(a)).toBe(shape(b));
    expect(a).not.toBe(b);
    expect(a.pos).not.toBe(b.pos);
    expect(a.links[0]).not.toBe(b.links[0]);
  });
});

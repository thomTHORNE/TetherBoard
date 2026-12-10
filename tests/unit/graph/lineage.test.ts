// lineageLinks.
//
// v1's lineageLinks(start) read `state.links`; the module takes the links as an
// argument (modules.md §3.3). Each case hands it a deep-frozen copy of the
// links, so a mutation of the input would throw. What is checked:
// - the result is a Set (checked without `instanceof`, so a Set of another
//   realm would pass too), and its members as an array, in insertion order
//   (the order is observable to a caller that iterates);
// - what was thrown, by name;
// - the input is left as it was.
// The hand-picked cases state their members; the random graphs and the odd
// containers record the whole description in a snapshot.
import { describe, expect, it } from 'vitest';
import type { Link } from '../../../src/schema/types';
import { useSnapshot } from '../shared/snapshot';
import { lineageLinks } from './subject';
import { deepFreeze, errorName, makeRng, shape, type Rng } from './helpers';

const snap = useSnapshot();

type Result = { ok: { isSet: boolean; ctor: string; members: unknown[] } } | { threw: string };

/** Runs one call and describes it: a Set and its members in order, or the error name. */
function describeCall(run: () => unknown, onSet?: (members: unknown[]) => void): Result {
  try {
    const r = run();
    const isSet = Object.prototype.toString.call(r) === '[object Set]';
    const members = isSet ? Array.from(r as Set<unknown>) : [];
    onSet?.(members);
    return {
      ok: {
        isSet,
        ctor: isSet ? String((r as object).constructor.name) : typeof r,
        members,
      },
    };
  } catch (e) {
    return { threw: errorName(e) };
  }
}

/** A copy for the call: same keys, same values, same holes; frozen. */
const frozenCopy = (links: unknown): unknown =>
  Array.isArray(links)
    ? deepFreeze(links.map((l: unknown) => (l && typeof l === 'object' ? { ...l } : l)))
    : links;

/** What the module answers for `links` and `start`. */
const answer = (links: unknown, start: unknown): Result =>
  describeCall(() => lineageLinks(frozenCopy(links) as Link[], start as string));

/**
 * Calls the module with the links and the start, and requires that it left the
 * links as they were and that a result is a Set. Returns the members, in
 * order, for the tests that state the expected answer ([] when it threw).
 */
function diff(links: unknown, start: unknown, label?: string): unknown[] {
  const before = shape(links);
  let members: unknown[] = [];
  const got = describeCall(
    () => lineageLinks(frozenCopy(links) as Link[], start as string),
    (m) => {
      members = m;
    },
  );
  if ('ok' in got) expect(got.ok, label).toMatchObject({ isSet: true, ctor: 'Set' });
  expect(shape(links), `${label ?? ''} input changed`).toBe(before);
  return members;
}

type Dir = 'forward' | 'both' | 'none';
const L = (id: string, a: string, b: string, dir: Dir = 'forward'): Link =>
  ({ id, a, b, dir }) as Link;

describe('lineageLinks: directions', () => {
  const chain = [L('l1', 'a', 'b'), L('l2', 'b', 'c'), L('l3', 'c', 'd')];

  it('walks forward first, then backward, from the middle of a chain', () => {
    // forward: l2, l3; backward: l1.
    expect(diff(chain, 'b')).toEqual(['l2', 'l3', 'l1']);
  });

  it('walks only forward from the head of a chain', () => {
    expect(diff(chain, 'a')).toEqual(['l1', 'l2', 'l3']);
  });

  it('walks only backward from the tail of a chain', () => {
    expect(diff(chain, 'd')).toEqual(['l3', 'l2', 'l1']);
  });

  it('does not take siblings: only ancestors and descendants', () => {
    const links = [L('l1', 'a', 'b'), L('l2', 'a', 'c'), L('l3', 'd', 'c')];
    expect(diff(links, 'b')).toEqual(['l1']); // up to a, but not across to c
    expect(diff(links, 'c')).toEqual(['l2', 'l3']);
    expect(diff(links, 'a')).toEqual(['l1', 'l2']); // down only, not to d's link
  });

  it('walks a "both" link from either end', () => {
    const links = [L('l1', 'a', 'b', 'both')];
    expect(diff(links, 'a')).toEqual(['l1']);
    expect(diff(links, 'b')).toEqual(['l1']);
  });

  it('walks a "none" link from either end', () => {
    const links = [L('l1', 'a', 'b', 'none')];
    expect(diff(links, 'a')).toEqual(['l1']);
    expect(diff(links, 'b')).toEqual(['l1']);
  });

  it('a loose link keeps walking in both directions along a chain', () => {
    const links = [L('l1', 'a', 'b', 'both'), L('l2', 'b', 'c', 'none'), L('l3', 'd', 'c', 'both')];
    expect(diff(links, 'a')).toEqual(['l1', 'l2', 'l3']);
    expect(diff(links, 'd')).toEqual(['l3', 'l2', 'l1']);
  });

  it('a one-way link ends the forward walk, a loose one before it does not', () => {
    // From c: forward finds nothing; backward finds l2 (b -> c), then the loose l1.
    const links = [L('l1', 'a', 'b', 'both'), L('l2', 'b', 'c')];
    expect(diff(links, 'c')).toEqual(['l2', 'l1']);
    // From b: forward reaches a through l1 (loose) and c through l2.
    expect(diff(links, 'b')).toEqual(['l1', 'l2']);
  });

  it('a forward link pointing at the start is found by the backward walk only', () => {
    const links = [L('l1', 'x', 'a')];
    expect(diff(links, 'a')).toEqual(['l1']);
    expect(diff(links, 'x')).toEqual(['l1']);
  });

  it('treats a missing or unknown dir as one-way', () => {
    // Not loose: from b the link a -> b is found only by the backward walk and
    // does not lead past a; the result equals the forward case, so the test
    // is about the walk order and about not crashing on the odd value.
    for (const dir of [undefined, '', 'back', 'FORWARD', 'both ', null, 0]) {
      const links = [{ id: 'l1', a: 'a', b: 'b', dir }, L('l2', 'b', 'c')];
      expect(diff(links, 'b', `dir ${String(dir)}`)).toEqual(['l2', 'l1']);
      expect(diff(links, 'c', `dir ${String(dir)}`)).toEqual(['l2', 'l1']);
    }
    // A link without a dir key at all.
    expect(diff([{ id: 'l1', a: 'a', b: 'b' }], 'b')).toEqual(['l1']);
  });

  it('an unknown dir does not make a link loose: a sibling past it stays out', () => {
    // a -(odd)-> b <-(odd)- c: from a, only l1; from b, both ends are one-way.
    const links = [{ id: 'l1', a: 'a', b: 'b', dir: 'sideways' }, L('l2', 'c', 'b')];
    expect(diff(links, 'a')).toEqual(['l1']);
    expect(diff(links, 'b')).toEqual(['l1', 'l2']);
  });
});

describe('lineageLinks: insertion order', () => {
  it('lists forward finds first, in breadth-first order, then backward finds', () => {
    const links = [
      L('up2', 'p', 'q'),
      L('up1', 'q', 's'),
      L('down1', 's', 't'),
      L('down2', 's', 'u'),
      L('down3', 't', 'v'),
    ];
    expect(diff(links, 's')).toEqual(['down1', 'down2', 'down3', 'up1', 'up2']);
  });

  it('within one node, follows the order of the links array', () => {
    const links = [L('z', 's', 'a'), L('y', 's', 'b'), L('x', 's', 'c')];
    expect(diff(links, 's')).toEqual(['z', 'y', 'x']);
    expect(diff([...links].reverse(), 's')).toEqual(['x', 'y', 'z']);
  });

  it('keeps the first position of a link found again by the other walk', () => {
    // A loose link is found forward and again backward; the Set keeps the
    // forward position.
    const links = [L('l1', 'a', 'b', 'both'), L('l2', 'b', 'c')];
    expect(diff(links, 'b')).toEqual(['l1', 'l2']);
    const flipped = [L('l2', 'b', 'c'), L('l1', 'a', 'b', 'both')];
    expect(diff(flipped, 'b')).toEqual(['l2', 'l1']);
  });
});

describe('lineageLinks: cycles, self-links, disconnected parts', () => {
  it('terminates on a cycle and finds every link of it', () => {
    const cycle = [L('l1', 'a', 'b'), L('l2', 'b', 'c'), L('l3', 'c', 'a')];
    expect(diff(cycle, 'a')).toEqual(['l1', 'l2', 'l3']);
    expect(diff(cycle, 'b')).toEqual(['l2', 'l3', 'l1']);
    expect(diff(cycle, 'c')).toEqual(['l3', 'l1', 'l2']);
  });

  it('terminates on a loose cycle and a two-card cycle', () => {
    const loose = [L('l1', 'a', 'b', 'both'), L('l2', 'b', 'c', 'none'), L('l3', 'c', 'a', 'both')];
    expect(diff(loose, 'b')).toEqual(['l1', 'l2', 'l3']);
    const pair = [L('l1', 'a', 'b'), L('l2', 'b', 'a')];
    expect(diff(pair, 'a')).toEqual(['l1', 'l2']);
    expect(diff(pair, 'b')).toEqual(['l2', 'l1']);
  });

  it('finds a self-link on its card and not elsewhere', () => {
    expect(diff([L('l1', 'a', 'a')], 'a')).toEqual(['l1']);
    expect(diff([L('l1', 'a', 'a')], 'b')).toEqual([]);
    expect(diff([L('l1', 'a', 'a', 'both')], 'a')).toEqual(['l1']);
    expect(diff([L('l1', 'a', 'a', 'none')], 'a')).toEqual(['l1']);
    expect(diff([L('l1', 'a', 'a'), L('l2', 'a', 'b')], 'a')).toEqual(['l1', 'l2']);
  });

  it('leaves out disconnected parts', () => {
    const links = [L('l1', 'a', 'b'), L('l2', 'x', 'y'), L('l3', 'y', 'z', 'both')];
    expect(diff(links, 'a')).toEqual(['l1']);
    expect(diff(links, 'y')).toEqual(['l3', 'l2']);
  });

  it('a long chain and a wide star (no recursion limit, no quadratic surprise)', () => {
    const chain: Link[] = [];
    for (let i = 0; i < 300; i++) chain.push(L(`l${i}`, `c${i}`, `c${i + 1}`));
    expect(diff(chain, 'c150')).toHaveLength(300);
    const star: Link[] = [];
    for (let i = 0; i < 300; i++)
      star.push(L(`s${i}`, i % 2 ? 'hub' : `leaf${i}`, i % 2 ? `leaf${i}` : 'hub'));
    expect(diff(star, 'hub')).toHaveLength(300);
    // leaf1 is hub's target: backward to hub, then to every card that points at hub.
    const fromLeaf = diff(star, 'leaf1');
    expect(fromLeaf).toHaveLength(151);
    expect(fromLeaf.slice(0, 2)).toEqual(['s1', 's0']);
  });
});

describe('lineageLinks: empty and missing', () => {
  it('returns an empty Set for no links, and for a start with no links', () => {
    expect(diff([], 'a')).toEqual([]);
    expect(diff([L('l1', 'x', 'y')], 'a')).toEqual([]);
  });

  it('returns a fresh Set every call', () => {
    const links = frozenCopy([L('l1', 'a', 'b')]) as Link[];
    const r1 = lineageLinks(links, 'a');
    const r2 = lineageLinks(links, 'a');
    expect(r1).not.toBe(r2);
    r1.add('extra');
    expect([...lineageLinks(links, 'a')]).toEqual(['l1']);
  });

  it('follows links to cards that do not exist', () => {
    const links = [L('l1', 'a', 'ghost'), L('l2', 'ghost', 'b'), L('l3', 'nowhere', 'a')];
    expect(diff(links, 'a')).toEqual(['l1', 'l2', 'l3']);
    expect(diff(links, 'ghost')).toEqual(['l2', 'l1', 'l3']);
    expect(diff(links, 'missing')).toEqual([]);
  });

  it('accepts a start that is not a string', () => {
    const links = [L('l1', 'a', 'b')];
    for (const start of [undefined, null, '', 0, NaN, {}, 'A']) {
      expect(diff(links, start, `start ${String(start)}`)).toEqual([]);
    }
  });

  it('a link without a source or target matches a start of undefined (v1 quirk)', () => {
    // v1-quirk: only `null` is treated as "no next card". A missing `b` gives
    // next === undefined, so the link counts as found and the walk goes on
    // from `undefined`, to the links that have no `a`.
    const links = [
      { id: 'l1', a: 'a', dir: 'forward' },
      { id: 'l2', b: 'x', dir: 'forward' },
    ];
    expect(diff(links, 'a')).toEqual(['l1', 'l2']);
    expect(diff(links, undefined)).toEqual(['l2', 'l1']);
    expect(diff(links, 'x')).toEqual(['l2', 'l1']); // l2's missing `a` leads to undefined, then to l1
  });

  it('a null end is skipped: the link is not found through it', () => {
    const links = [
      { id: 'l1', a: 'a', b: null, dir: 'forward' },
      { id: 'l2', a: null, b: 'a', dir: 'forward' },
      { id: 'l3', a: 'a', b: null, dir: 'both' },
      { id: 'l4', a: null, b: 'a', dir: 'both' },
    ];
    // Every hop from 'a' lands on null, which counts as "no next card".
    expect(diff(links, 'a')).toEqual([]);
    // From null itself the same links are found through the null end.
    expect(diff(links, null)).toEqual(['l2', 'l3', 'l4', 'l1']);
    expect(diff([{ id: 'l1', a: 'a', b: null, dir: 'forward' }], 'a')).toEqual([]);
  });

  it('an empty-string card id is an ordinary id', () => {
    const links = [L('l1', '', 'a'), L('l2', 'a', '')];
    expect(diff(links, '')).toEqual(['l1', 'l2']);
  });

  it('skips the holes of a sparse links array', () => {
    const sparse: unknown[] = [L('l1', 'a', 'b'), , L('l2', 'b', 'c')];
    expect(diff(sparse, 'a')).toEqual(['l1', 'l2']);
  });

  it('throws a TypeError on a null or undefined entry, before anything is walked', () => {
    for (const bad of [null, undefined]) {
      expect(diff([L('l1', 'a', 'b'), bad], 'a')).toEqual([]);
      expect(diff([bad], 'zzz')).toEqual([]);
    }
    // The members are [] only because the call threw.
    expect(answer([null], 'a')).toEqual({ threw: 'TypeError' });
  });

  it('throws a TypeError when links is not an array', () => {
    for (const bad of [undefined, null]) {
      expect(diff(bad, 'a', String(bad))).toEqual([]);
      expect(answer(bad, 'a')).toEqual({ threw: 'TypeError' });
    }
    // Other values have no usable `forEach`; what each does is in the snapshot.
    for (const bad of [{}, 'abc', 5, { forEach: 1 }]) {
      diff(bad, 'a', shape(bad));
      snap.add(answer(bad, 'a'), shape(bad));
    }
  });
});

describe('lineageLinks: odd links', () => {
  it('collects link ids as they are: duplicates once, missing and odd ids too', () => {
    const dup = [L('l1', 'a', 'b'), L('l1', 'a', 'c'), L('l2', 'a', 'd')];
    expect(diff(dup, 'a')).toEqual(['l1', 'l2']);
    const odd = [
      { a: 'a', b: 'b', dir: 'forward' },
      { id: 7, a: 'a', b: 'c', dir: 'forward' },
      { id: '', a: 'a', b: 'd' },
    ];
    expect(diff(odd, 'a')).toEqual([undefined, 7, '']);
  });

  it('keeps two links with the same ends apart (different ids, any pins)', () => {
    const links = [
      L('l1', 'a', 'b'),
      L('l2', 'a', 'b'),
      { id: 'l3', a: 'a', b: 'b', dir: 'forward', am: 'p1', bm: 'p2' },
      { id: 'l4', a: 'b', b: 'a', dir: 'forward', am: '', bm: null },
    ];
    expect(diff(links, 'a')).toEqual(['l1', 'l2', 'l3', 'l4']);
    expect(diff(links, 'b')).toEqual(['l4', 'l1', 'l2', 'l3']);
  });

  it('ignores every field other than id, a, b and dir', () => {
    const links = [
      {
        id: 'l1',
        a: 'a',
        b: 'b',
        dir: 'forward',
        as: 'top',
        bs: 'left',
        label: 'x',
        extra: { deep: [1] },
      },
    ];
    expect(diff(links, 'a')).toEqual(['l1']);
  });

  it('does not change the links it is given', () => {
    const links = [L('l1', 'a', 'b'), L('l2', 'b', 'c', 'both')];
    const before = shape(links);
    lineageLinks(deepFreeze(links), 'b');
    expect(shape(links)).toBe(before);
  });
});

// ---------------------------------------------------------------------------
// Seeded random link graphs

type GenMode = 'sparse' | 'dense' | 'chain' | 'junk';
const JUNK_ENDS: readonly unknown[] = [undefined, undefined, null, '', 0, 'ghost'];
const JUNK_DIRS: readonly unknown[] = [undefined, 'back', '', null, 'FORWARD', 'both', 'none'];

function genLinks(r: Rng, mode: GenMode): { links: unknown[]; start: unknown; cards: string[] } {
  const n = 1 + r.int(8);
  const cards = Array.from({ length: n }, (_, i) => `c${i + 1}`);
  const count =
    mode === 'sparse'
      ? r.int(n + 1)
      : mode === 'dense'
        ? 3 + r.int(14)
        : mode === 'chain'
          ? Math.max(0, n - 1)
          : r.int(11);
  const junk = mode === 'junk';
  const end = (): unknown => {
    if (junk && r.chance(0.12)) return r.pick(JUNK_ENDS);
    return r.chance(0.06) ? 'ghost' : r.pick(cards);
  };
  const links: unknown[] = [];
  for (let i = 0; i < count; i++) {
    let a = mode === 'chain' ? cards[i] : end();
    let b = mode === 'chain' ? cards[i + 1] : end();
    if (mode === 'chain' && r.chance(0.4)) [a, b] = [b, a];
    if (mode === 'dense' && r.chance(0.08)) b = a; // self-link
    const dir =
      junk && r.chance(0.2) ? r.pick(JUNK_DIRS) : r.pick(['forward', 'forward', 'both', 'none']);
    const entries: [string, unknown][] = [];
    const id: unknown = junk && r.chance(0.1) ? r.pick([undefined, 'l0', 7, '']) : `l${i}`;
    // An undefined value is sometimes a missing key, sometimes a present one.
    const put = (k: string, v: unknown): void => {
      if (v === undefined && r.chance(0.5)) return;
      entries.push([k, v]);
    };
    put('id', id);
    put('a', a);
    put('b', b);
    put('dir', dir);
    if (r.chance(0.2)) entries.push(['am', r.pick(['p1', '', null, undefined])]);
    if (r.chance(0.2)) entries.push(['bs', r.pick(['top', 'left'])]);
    if (r.chance(0.1)) entries.push(['label', 'x']);
    if (r.chance(0.2)) {
      for (let k = entries.length - 1; k > 0; k--) {
        const j = r.int(k + 1);
        [entries[k], entries[j]] = [
          entries[j] as [string, unknown],
          entries[k] as [string, unknown],
        ];
      }
    }
    links.push(Object.fromEntries(entries));
  }
  if (junk && links.length && r.chance(0.12))
    links[r.int(links.length)] = r.pick([null, undefined]);
  if (junk && links.length > 2 && r.chance(0.05)) delete links[r.int(links.length)]; // a hole
  const start =
    junk && r.chance(0.12) ? r.pick(JUNK_ENDS) : r.chance(0.05) ? 'ghost' : r.pick(cards);
  return { links, start, cards };
}

describe('lineageLinks: 600 seeded random link graphs', () => {
  it('answers (members in order, errors by name, input untouched)', () => {
    const r = makeRng(20261208);
    const modes: GenMode[] = ['sparse', 'dense', 'chain', 'junk'];
    const seen = {
      nonEmpty: 0,
      empty: 0,
      throws: 0,
      loose: 0,
      backwardOnly: 0,
      looseReversed: 0,
      nullEnd: 0,
      undefinedEnd: 0,
      selfLink: 0,
      cycleFound: 0,
      hole: 0,
      unknownDir: 0,
    };
    for (let i = 0; i < 600; i++) {
      const { links, start } = genLinks(r, modes[i % modes.length] as GenMode);
      const label = `case ${i} mode ${modes[i % modes.length]}`;
      const members = diff(links, start, label);
      const got = answer(links, start);
      snap.add(got, i);
      if ('threw' in got) seen.throws++;
      else if (members.length) seen.nonEmpty++;
      else seen.empty++;
      const objs = links.filter((l): l is Record<string, unknown> => !!l && typeof l === 'object');
      if (objs.some((l) => l.dir === 'both' || l.dir === 'none')) seen.loose++;
      if (objs.some((l) => l.dir === 'forward' && l.b === start && members.includes(l.id)))
        seen.backwardOnly++;
      if (
        objs.some(
          (l) =>
            (l.dir === 'both' || l.dir === 'none') &&
            l.b === start &&
            l.a !== start &&
            members.includes(l.id),
        )
      )
        seen.looseReversed++;
      if (objs.some((l) => (l.a === null || l.b === null) && (l.a === start || l.b === start)))
        seen.nullEnd++;
      if (objs.some((l) => (l.a === undefined || l.b === undefined) && members.includes(l.id)))
        seen.undefinedEnd++;
      if (objs.some((l) => l.a === l.b && l.a !== undefined && members.includes(l.id)))
        seen.selfLink++;
      if (
        objs.length >= 3 &&
        members.length >= 3 &&
        objs.some((l) => l.a === start && members.includes(l.id)) &&
        objs.some((l) => l.b === start && members.includes(l.id))
      )
        seen.cycleFound++;
      if (links.length && Object.keys(links).length !== links.length) seen.hole++;
      if (objs.some((l) => l.dir !== 'forward' && l.dir !== 'both' && l.dir !== 'none'))
        seen.unknownDir++;
    }
    // The corpus reaches every branch of the walk.
    for (const [k, v] of Object.entries(seen))
      expect(v, `corpus reaches "${k}"`).toBeGreaterThanOrEqual(5);
  });
});

// ---------------------------------------------------------------------------
// Properties (new side only; intent, not v1's text)

/**
 * An independent model for clean graphs (string ends, unique ids, known
 * dirs), written as a fixed point over card sets instead of v1's queue: the
 * forward walk finds a link when its source is reached (or, for a loose
 * link, its target), and reaches the other end; the backward walk is the
 * mirror image.
 */
function model(links: readonly Link[], start: string): Set<string> {
  const found = new Set<string>();
  for (const forward of [true, false]) {
    const reached = new Set([start]);
    for (let changed = true; changed;) {
      changed = false;
      for (const l of links) {
        const loose = l.dir === 'both' || l.dir === 'none';
        const fromA = forward ? reached.has(l.a) : loose && reached.has(l.a);
        const fromB = forward ? loose && reached.has(l.b) : reached.has(l.b);
        if (fromA || fromB) found.add(l.id);
        // fromA walks a -> b going forward; going backward the same hop
        // (loose only) also goes a -> b. fromB walks b -> a in both.
        if (fromA && !reached.has(l.b)) {
          reached.add(l.b);
          changed = true;
        }
        if (fromB && !reached.has(l.a)) {
          reached.add(l.a);
          changed = true;
        }
      }
    }
  }
  return found;
}

describe('lineageLinks: properties', () => {
  const cases = (() => {
    const r = makeRng(77);
    const out: { links: Link[]; start: string }[] = [];
    for (let i = 0; i < 300; i++) {
      const g = genLinks(r, (['sparse', 'dense', 'chain'] as const)[i % 3] as GenMode);
      const links = (g.links as Record<string, unknown>[]).map(
        (l, k) => ({ ...l, id: `u${k}`, dir: l.dir ?? 'forward' }) as unknown as Link,
      );
      out.push({ links, start: g.start as string });
    }
    return out;
  })();

  it('equals an independent fixed-point model on clean graphs', () => {
    for (const [i, c] of cases.entries()) {
      const got = [...lineageLinks(deepFreeze(c.links.map((l) => ({ ...l }))), c.start)].sort();
      expect(got, `case ${i}`).toEqual([...model(c.links, c.start)].sort());
    }
  });

  it('is a subset of the link ids, with no repeats', () => {
    for (const c of cases) {
      const ids = new Set(c.links.map((l) => l.id));
      for (const id of lineageLinks(c.links, c.start)) expect(ids.has(id)).toBe(true);
    }
  });

  it('treats "none" exactly like "both"', () => {
    for (const [i, c] of cases.entries()) {
      const asBoth = c.links.map((l) => (l.dir === 'none' ? { ...l, dir: 'both' as const } : l));
      expect([...lineageLinks(asBoth, c.start)], `case ${i}`).toEqual([
        ...lineageLinks(c.links, c.start),
      ]);
    }
  });

  it('is not changed by a link in a part of the graph the start cannot reach', () => {
    for (const [i, c] of cases.entries()) {
      const extra = { id: 'zz', a: 'zz1', b: 'zz2', dir: 'both' } as Link;
      expect([...lineageLinks([...c.links, extra], c.start)], `case ${i}`).toEqual([
        ...lineageLinks(c.links, c.start),
      ]);
    }
  });

  it('is the same on every call (no state kept between calls)', () => {
    for (const c of cases.slice(0, 60)) {
      const first = [...lineageLinks(c.links, c.start)];
      lineageLinks(c.links, 'c1');
      expect([...lineageLinks(c.links, c.start)]).toEqual(first);
    }
  });

  it('every link that touches the start is in its lineage', () => {
    // Loose links are walked from either end; a one-way link is found by the
    // forward walk at its source and the backward walk at its target.
    for (const [i, c] of cases.entries()) {
      const got = lineageLinks(c.links, c.start);
      for (const l of c.links)
        if (l.a === c.start || l.b === c.start)
          expect(got.has(l.id), `case ${i} ${l.id}`).toBe(true);
    }
  });
});

// matchesFilter against v1.
//
// v1: `filterKeys.size > 0 && card.tags.some(t => filterKeys.has(tagKey(t)))`,
// with tagKey = prop + ':' + label.trim().toLowerCase(). v1 callers:
// updateCardEl (the `match` class of every card) and renderFilter (the count
// of matching cards). `filterKeys` is rebuilt only by renderFilter, from the
// chips in `filterTags`; the new function takes the keys as an argument.
import { describe, expect, it } from 'vitest';
import { card, expectSame, genScene, keysOf, runBoth, tag, useV1 } from './helpers';

const v1 = useV1();

/** One card, one key set: v1 (filterKeys set directly) against the new function. */
function diff(c: unknown, keys: ReadonlySet<string>, label?: string): unknown {
  return expectSame(runBoth(v1(), { cards: [c], keys, input: '' }).matchesFilter(c), label);
}

describe('matchesFilter: the rule', () => {
  it('is false when no filter is active, whatever the card has', () => {
    expect(diff(card([tag('custom', 'a')]), keysOf())).toBe(false);
    expect(diff(card([]), keysOf())).toBe(false);
  });

  it('does not even read the tags while no filter is active', () => {
    // v1 short-circuits on `size > 0`: a card without tags does not throw.
    expect(diff({ id: 'x' }, keysOf())).toBe(false);
    expect(diff(null, keysOf())).toBe(false);
  });

  it('is true when one tag key is in the set', () => {
    expect(diff(card([tag('custom', 'a')]), keysOf('custom:a'))).toBe(true);
  });

  it('finds the matching tag at any position', () => {
    const tags = [tag('custom', 'x'), tag('custom', 'y'), tag('type', 'Goal'), tag('custom', 'a')];
    expect(diff(card(tags), keysOf('custom:a'))).toBe(true);
    expect(diff(card(tags), keysOf('type:goal'))).toBe(true);
    expect(diff(card(tags), keysOf('custom:x'))).toBe(true);
  });

  it('is true when any one of several active keys matches (OR, not AND)', () => {
    expect(diff(card([tag('custom', 'a')]), keysOf('custom:zzz', 'custom:a'))).toBe(true);
  });

  it('is false for a card without tags, or without a matching tag', () => {
    expect(diff(card([]), keysOf('custom:a'))).toBe(false);
    expect(diff(card([tag('custom', 'b')]), keysOf('custom:a'))).toBe(false);
  });

  it('is false for keys of tags that no longer exist on the card', () => {
    expect(diff(card([tag('custom', 'b')]), keysOf('custom:gone', 'type:goal'))).toBe(false);
  });

  it('compares the tag as a key: trimmed and lower-cased', () => {
    expect(diff(card([tag('custom', '  Alpha \t')]), keysOf('custom:alpha'))).toBe(true);
    expect(diff(card([tag('type', 'OPEN QUESTION')]), keysOf('type:open question'))).toBe(true);
    expect(diff(card([tag('custom', '\u00a0Alpha\u00a0')]), keysOf('custom:alpha'))).toBe(true);
  });

  it('does not normalise the keys in the set', () => {
    expect(diff(card([tag('custom', 'alpha')]), keysOf('custom:Alpha'))).toBe(false);
    expect(diff(card([tag('custom', 'alpha')]), keysOf('custom: alpha'))).toBe(false);
    expect(diff(card([tag('custom', 'alpha')]), keysOf('custom:alpha '))).toBe(false);
    expect(diff(card([tag('custom', 'alpha')]), keysOf(' custom:alpha'))).toBe(false);
  });

  it('keeps type tags and custom tags apart', () => {
    expect(diff(card([tag('type', 'goal')]), keysOf('custom:goal'))).toBe(false);
    expect(diff(card([tag('custom', 'goal')]), keysOf('type:goal'))).toBe(false);
    expect(diff(card([tag('custom', 'goal')]), keysOf('goal'))).toBe(false);
  });

  it('uses the case folding of toLowerCase (not locale compare)', () => {
    expect(diff(card([tag('custom', 'İstanbul')]), keysOf('custom:i\u0307stanbul'))).toBe(true);
    expect(diff(card([tag('custom', 'ÉCOLE')]), keysOf('custom:école'))).toBe(true);
    expect(diff(card([tag('custom', 'e\u0301cole')]), keysOf('custom:école'))).toBe(false);
    expect(diff(card([tag('custom', 'ǅ')]), keysOf('custom:ǆ'))).toBe(true);
  });

  it('matches a blank-label tag if its key is in the set (it is not skipped here)', () => {
    // boardTags skips blank labels, so no chip can name this key; a hand-made set can.
    expect(diff(card([tag('custom', '   ')]), keysOf('custom:'))).toBe(true);
    expect(diff(card([tag('custom', '')]), keysOf('custom:'))).toBe(true);
  });

  it('does not change the card or the set', () => {
    const c = card([tag('custom', ' A ')], { num: 3 });
    const before = JSON.stringify(c);
    const keys = keysOf('custom:a');
    runBoth(v1(), { cards: [c], keys, input: '' }).matchesFilter(c);
    expect(JSON.stringify(c)).toBe(before);
    expect([...keys]).toEqual(['custom:a']);
  });

  it('returns a real boolean, never a truthy value', () => {
    expect(typeof diff(card([tag('custom', 'a')]), keysOf('custom:a'))).toBe('boolean');
    expect(typeof diff(card([]), keysOf())).toBe('boolean');
  });
});

describe('matchesFilter: messy tags', () => {
  it('uses the prop as it is: an unknown or missing prop makes its own key', () => {
    expect(diff(card([{ prop: 'other', label: 'a' }]), keysOf('other:a'))).toBe(true);
    expect(diff(card([{ label: 'a' }]), keysOf('undefined:a'))).toBe(true);
    expect(diff(card([{ prop: null, label: 'a' }]), keysOf('null:a'))).toBe(true);
    expect(diff(card([{ prop: 7, label: 'a' }]), keysOf('7:a'))).toBe(true);
    expect(diff(card([{ prop: 'Type', label: 'a' }]), keysOf('type:a'))).toBe(false);
  });

  it('throws like v1 when a label is not a string (the same error name)', () => {
    for (const label of [undefined, null, 5, true, ['a'], {}]) {
      diff(card([{ prop: 'custom', label }]), keysOf('custom:a'), String(label));
    }
    // The throw happens at that tag only: an earlier match stops the scan first.
    expect(diff(card([tag('custom', 'a'), { prop: 'custom' }]), keysOf('custom:a'))).toBe(true);
    diff(card([{ prop: 'custom' }, tag('custom', 'a')]), keysOf('custom:a'));
  });

  it('throws like v1 for a tag that is null or not an object', () => {
    diff(card([null]), keysOf('custom:a'));
    diff(card([undefined]), keysOf('custom:a'));
    diff(card([5]), keysOf('custom:a'));
    diff(card(['custom:a']), keysOf('custom:a'));
  });

  it('throws like v1 when the card has no usable tags list', () => {
    for (const tags of [undefined, null, 'abc', 3, {}, { some: 1 }]) {
      diff(card(tags), keysOf('custom:a'), String(tags));
    }
    diff({ id: 'x' }, keysOf('custom:a'));
    diff(null, keysOf('custom:a'));
    diff(undefined, keysOf('custom:a'));
  });

  it('skips the holes of a sparse tags array, as Array.some does', () => {
    const tags: unknown[] = [];
    tags[2] = tag('custom', 'a');
    expect(diff(card(tags), keysOf('custom:a'))).toBe(true);
    expect(diff(card(new Array(3)), keysOf('custom:a'))).toBe(false);
  });

  it('accepts a tags object whose some() is its own (the call is not typed to Array)', () => {
    const odd = { some: () => true };
    diff(card(odd), keysOf('custom:a'));
  });
});

describe('matchesFilter: through renderFilter (how v1 builds filterKeys)', () => {
  it('uses the keys renderFilter derives from the filter chips', () => {
    const o = v1();
    const chips = [
      { key: 'custom:alpha', prop: 'custom', label: 'Alpha', color: '#111111' },
      { key: 'type:goal', prop: 'type', label: 'Goal', color: '#387dc9' },
      { key: 'custom:stale', prop: 'custom', label: 'Stale', color: '#222222' },
    ];
    const cards = [
      card([tag('custom', ' ALPHA ')]),
      card([tag('type', 'Goal')]),
      card([tag('custom', 'beta')]),
      card([]),
    ];
    o.set('state', { cards, links: [], frames: [], seq: 0 });
    o.set('filterTags', chips);
    o.fn.renderFilter();
    const keys = new Set(o.get('filterKeys') as Set<string>);
    expect([...keys]).toEqual(['custom:alpha', 'type:goal', 'custom:stale']);

    const hits = cards.map((c) =>
      expectSame(runBoth(o, { cards, keys, input: '' }).matchesFilter(c)),
    );
    expect(hits).toEqual([true, true, false, false]);

    // A chip removed: v1 rebuilds the keys and the same card stops matching.
    o.set('filterTags', []);
    o.fn.renderFilter();
    const none = new Set(o.get('filterKeys') as Set<string>);
    expect(none.size).toBe(0);
    expect(expectSame(runBoth(o, { cards, keys: none, input: '' }).matchesFilter(cards[0]))).toBe(
      false,
    );
  });
});

describe('matchesFilter: generated boards', () => {
  it('agrees with v1 on every card of 300 seeded messy boards (result or error name)', () => {
    let trues = 0;
    let falses = 0;
    let throws = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const scene = genScene(seed);
      const both = runBoth(v1(), scene);
      for (const c of scene.cards) {
        const pair = both.matchesFilter(c);
        expectSame(pair, `seed ${seed}`);
        if ('threw' in pair.want) throws++;
        else if (pair.want.ok === true) trues++;
        else falses++;
      }
    }
    // The generator must reach all three outcomes, or the comparison proves little.
    expect(trues).toBeGreaterThan(50);
    expect(falses).toBeGreaterThan(200);
    expect(throws).toBeGreaterThan(5);
  });
});

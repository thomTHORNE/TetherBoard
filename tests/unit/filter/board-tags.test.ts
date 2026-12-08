// boardTags against v1.
//
// v1 collects every tag of every card into a Map keyed by tagKey: blank labels
// (label.trim() empty) are skipped; the first occurrence of a key fixes its
// prop, trimmed label and colour; `count` counts the occurrences. The result
// is [...map.values()] sorted by
//   (a.prop === b.prop ? 0 : a.prop === 'type' ? -1 : 1) || a.label.localeCompare(b.label)
// v1 callers: filterOptions, renderFilterMenu (empty-state text), addFilter
// (finds the tag a chip is made from).
import { describe, expect, it } from 'vitest';
import { card, deepFreeze, expectSame, genScene, runBoth, tag, useV1 } from './helpers';

const v1 = useV1();

type Row = { key: string; prop: string; label: string; color: unknown; count: number };

/** The cards go to v1 as `state.cards` and to the new function as its argument. */
function diff(cards: readonly unknown[], label?: string): Row[] {
  return expectSame(
    runBoth(v1(), { cards, keys: new Set(), input: '' }).boardTags(),
    label,
  ) as Row[];
}

const labelsOf = (rows: readonly Row[]): string[] => rows.map((r) => r.label);

describe('boardTags: collecting', () => {
  it('returns an empty list for no cards, and for cards without tags', () => {
    expect(diff([])).toEqual([]);
    expect(diff([card([]), card([])])).toEqual([]);
  });

  it('describes a tag as { key, prop, label, color, count } in that key order', () => {
    const rows = diff([card([tag('custom', 'Alpha', '#abcdef')])]);
    expect(rows).toEqual([
      { key: 'custom:alpha', prop: 'custom', label: 'Alpha', color: '#abcdef', count: 1 },
    ]);
    expect(Object.keys(rows[0] as object)).toEqual(['key', 'prop', 'label', 'color', 'count']);
  });

  it('counts a tag once per card that has it, and again for a repeat on the same card', () => {
    const rows = diff([
      card([tag('custom', 'a')]),
      card([tag('custom', 'a'), tag('custom', 'a')]),
      card([tag('custom', 'b')]),
    ]);
    expect(rows.map((r) => [r.key, r.count])).toEqual([
      ['custom:a', 3],
      ['custom:b', 1],
    ]);
  });

  it('merges labels that differ only in case and surrounding whitespace', () => {
    const rows = diff([
      card([tag('custom', 'Alpha')]),
      card([tag('custom', ' ALPHA ')]),
      card([tag('custom', 'alpha\t')]),
      card([tag('custom', '\u00a0alpha')]),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.count).toBe(4);
  });

  it('lets the first occurrence decide prop, label (trimmed, original case) and colour', () => {
    const rows = diff([
      card([tag('custom', '  Alpha  ', 'red')]),
      card([tag('custom', 'ALPHA', 'blue')]),
    ]);
    expect(rows).toEqual([
      { key: 'custom:alpha', prop: 'custom', label: 'Alpha', color: 'red', count: 2 },
    ]);
  });

  it('keeps the first colour per key, even a missing one', () => {
    const noColor = { id: 't', prop: 'custom', label: 'a', color: undefined };
    const rows = diff([card([noColor]), card([tag('custom', 'a', 'blue')])]);
    expect(rows[0]?.color).toBeUndefined();
    expect(rows[0]?.count).toBe(2);
    const second = diff([card([tag('custom', 'a', null)]), card([tag('custom', 'a', 'blue')])]);
    expect(second[0]?.color).toBeNull();
    // `color: undefined` stays a key of the row (shape sees it; JSON drops it).
    expect(Object.keys(rows[0] as object)).toContain('color');
  });

  it('skips blank labels: empty, spaces, tabs, no-break space, BOM', () => {
    const rows = diff([
      card([
        tag('custom', ''),
        tag('custom', '   '),
        tag('custom', '\t\n'),
        tag('type', ' '),
        tag('custom', '\u00a0'),
        tag('custom', '\ufeff'),
        tag('custom', 'kept'),
      ]),
    ]);
    expect(labelsOf(rows)).toEqual(['kept']);
  });

  it('does not skip a label that is blank only to the eye', () => {
    // U+200B (zero width space) is not whitespace for trim().
    expect(diff([card([tag('custom', '\u200b')])])).toHaveLength(1);
  });

  it('keeps type tags and custom tags with the same label apart', () => {
    const rows = diff([card([tag('type', 'Goal', 'blue'), tag('custom', 'goal', 'red')])]);
    expect(rows.map((r) => r.key)).toEqual(['type:goal', 'custom:goal']);
  });

  it('does not change the cards, and works on frozen ones', () => {
    const cards = [card([tag('custom', ' B '), tag('type', 'goal'), tag('custom', 'a')])];
    const before = JSON.stringify(cards);
    diff(cards);
    expect(JSON.stringify(cards)).toBe(before);
    diff(deepFreeze([card([tag('custom', ' B '), tag('custom', 'a')])]));
  });

  it('returns fresh row objects on every call (the tags themselves are not returned)', () => {
    const cards = [card([tag('custom', 'a')])];
    const first = diff(cards);
    const second = diff(cards);
    expect(first[0]).not.toBe(second[0]);
    expect(first[0]).not.toBe((cards[0] as { tags: unknown[] }).tags[0]);
  });
});

describe('boardTags: order', () => {
  it('puts type tags before custom tags, then sorts by label', () => {
    const rows = diff([
      card([
        tag('custom', 'zeta'),
        tag('custom', 'alpha'),
        tag('type', 'Risk'),
        tag('type', 'Action'),
        tag('type', 'Goal'),
      ]),
    ]);
    expect(rows.map((r) => r.key)).toEqual([
      'type:action',
      'type:goal',
      'type:risk',
      'custom:alpha',
      'custom:zeta',
    ]);
  });

  it('sorts with localeCompare: case-insensitive first, lower before upper on a tie', () => {
    const rows = diff([card(['b', 'B', 'a', 'A', 'c', 'C'].map((l) => tag('custom', l)))]);
    // Keys merge b/B, a/A, c/C; the label of the first occurrence is kept.
    expect(labelsOf(rows)).toEqual(['b', 'a', 'c'].sort());
    const mixed = diff([card(['b', 'A', 'c', 'a2', 'B2'].map((l) => tag('custom', l)))]);
    expect(labelsOf(mixed)).toEqual(['A', 'a2', 'b', 'B2', 'c']);
  });

  it('sorts accented labels next to their base letter, not after z', () => {
    const rows = diff([
      card(
        ['zebra', 'école', 'eagle', 'Éclair', 'ägypten', 'apple', 'ö', 'o', 'p'].map((l) =>
          tag('custom', l),
        ),
      ),
    ]);
    expect(labelsOf(rows)).toEqual([
      'ägypten',
      'apple',
      'eagle',
      'Éclair',
      'école',
      'o',
      'ö',
      'p',
      'zebra',
    ]);
  });

  it('orders canonically equivalent labels by first appearance (localeCompare gives 0)', () => {
    // 'é' (one code point) and 'e' + U+0301 make different keys but compare equal.
    const a = diff([card([tag('custom', 'é'), tag('custom', 'e\u0301')])]);
    const b = diff([card([tag('custom', 'e\u0301'), tag('custom', 'é')])]);
    expect(a).toHaveLength(2);
    expect(b).toHaveLength(2);
    expect(a.map((r) => r.label)).not.toEqual(b.map((r) => r.label));
  });

  it('sorts digits, punctuation, emoji and CJK as the engine does', () => {
    diff([
      card(
        [
          '10',
          '9',
          '2',
          '#5',
          '_',
          '-',
          '.',
          '😀',
          '日本',
          '漢字',
          'ひらがな',
          'a b',
          'a-b',
          'a_b',
          'ab',
          'x  y',
          'x y',
        ].map((l) => tag('custom', l)),
      ),
    ]);
  });

  it('sorts types among themselves by label, and ignores the card order', () => {
    const one = diff([card([tag('type', 'Goal')]), card([tag('type', 'Action')])]);
    const two = diff([card([tag('type', 'Action')]), card([tag('type', 'Goal')])]);
    expect(labelsOf(one)).toEqual(['Action', 'Goal']);
    expect(labelsOf(two)).toEqual(['Action', 'Goal']);
  });

  it('puts type tags with the prop "type" first and treats every other prop as custom-like', () => {
    // v1 compares `a.prop === 'type'` only; any other prop value is not a "type".
    diff([
      card([
        tag('custom', 'b'),
        tag('other', 'a'),
        tag('type', 'c'),
        tag('', 'd'),
        { id: 't', label: 'e', color: 'red' },
        tag('Type', 'f'),
        tag('type', 'a'),
      ]),
    ]);
  });

  it('gives the same order as v1 for equal labels of different props', () => {
    diff([card([tag('custom', 'same'), tag('type', 'same'), tag('other', 'same')])]);
    diff([card([tag('other', 'same'), tag('type', 'same'), tag('custom', 'same')])]);
  });
});

describe('boardTags: messy input (result or error name must match v1)', () => {
  it('throws for a label that is not a string', () => {
    for (const label of [undefined, null, 5, true, ['a'], {}]) {
      diff([card([{ prop: 'custom', label }])], String(label));
    }
  });

  it('throws at a bad tag even after valid ones, and for a tag that is not an object', () => {
    diff([card([tag('custom', 'a'), { prop: 'custom' }])]);
    diff([card([tag('custom', 'a')]), card([{ prop: 'custom', label: null }])]);
    diff([card([null])]);
    diff([card([undefined])]);
    diff([card([5])]);
  });

  it('throws for a card with no usable tags list or for a non-card', () => {
    for (const c of [{ id: 'x' }, card(null), card('abc'), card(3), card({}), null, undefined, 5]) {
      diff([c], String(c));
    }
  });

  it('skips blank labels before reading anything else, so a blank tag with no prop is fine', () => {
    expect(diff([card([{ label: '  ' }])])).toEqual([]);
  });

  it('uses a missing prop or a missing colour as it is', () => {
    const rows = diff([card([{ label: 'a' }, { prop: 'custom', label: 'b' }])]);
    // The order of two different non-type props is whatever v1's comparator gives (compared above).
    expect(rows.map((r) => r.key).sort()).toEqual(['custom:b', 'undefined:a']);
  });

  it('handles sparse tag lists and sparse card lists as forEach does', () => {
    const tags: unknown[] = [];
    tags[3] = tag('custom', 'a');
    expect(diff([card(tags)])).toHaveLength(1);
    const cards: unknown[] = [];
    cards[2] = card([tag('custom', 'a')]);
    expect(diff(cards)).toHaveLength(1);
  });
});

describe('boardTags: generated boards', () => {
  it('agrees with v1 on 300 seeded messy boards (rows, order, colours, or error name)', () => {
    let nonEmpty = 0;
    let throws = 0;
    let multiType = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const scene = genScene(seed);
      const pair = runBoth(v1(), scene).boardTags();
      const value = expectSame(pair, `seed ${seed}`);
      if ('threw' in pair.want) throws++;
      else if ((value as Row[]).length > 0) nonEmpty++;
      if (Array.isArray(value) && (value as Row[]).some((r) => r.prop === 'type')) multiType++;
    }
    expect(nonEmpty).toBeGreaterThan(150);
    expect(throws).toBeGreaterThan(5);
    expect(multiType).toBeGreaterThan(50);
  });

  it('the rows are a function of the tags only: reversing the cards keeps the same set of keys', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const scene = genScene(seed);
      const rows = diff(scene.cards);
      const reversed = diff([...scene.cards].reverse());
      // Same keys either way when neither throws (a throwing board throws both ways or neither: compared above).
      if (Array.isArray(rows) && Array.isArray(reversed)) {
        expect(new Set(reversed.map((r) => r.key))).toEqual(new Set(rows.map((r) => r.key)));
        expect(reversed.reduce((n, r) => n + r.count, 0)).toBe(
          rows.reduce((n, r) => n + r.count, 0),
        );
      }
    }
  });
});

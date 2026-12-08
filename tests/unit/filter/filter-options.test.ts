// filterOptions against v1.
//
// v1: q = input.trim().toLowerCase(); boardTags() without the tags whose key is
// already in filterKeys, and, when q is not empty, only those whose label
// (lower-cased) contains q. The prop is not searched. v1 callers:
// renderFilterMenu (the menu rows) and the keydown handler (Enter adds
// `opts[filterActive]`, arrows clamp to `opts.length`).
import { describe, expect, it } from 'vitest';
import {
  card,
  deepFreeze,
  expectSame,
  genScene,
  keysOf,
  makeRng,
  runBoth,
  tag,
  useV1,
} from './helpers';

const v1 = useV1();

type Row = { key: string; prop: string; label: string; color: unknown; count: number };

function diff(
  cards: readonly unknown[],
  keys: ReadonlySet<string>,
  input: string,
  label?: string,
): Row[] {
  return expectSame(runBoth(v1(), { cards, keys, input }).filterOptions(), label) as Row[];
}

const keysOfRows = (rows: readonly Row[]): string[] => rows.map((r) => r.key);

const BOARD = [
  card([tag('type', 'Goal', '#387dc9'), tag('custom', 'Alpha', '#111111')]),
  card([
    tag('type', 'Goal', '#000000'),
    tag('custom', 'beta', '#222222'),
    tag('custom', 'Alphabet'),
  ]),
  card([tag('custom', 'Gamma Ray'), tag('type', 'Action', '#50946e'), tag('custom', '   ')]),
];

describe('filterOptions: no query', () => {
  it('returns every board tag, in boardTags order, when the box is empty and no filter is active', () => {
    const rows = diff(BOARD, keysOf(), '');
    expect(keysOfRows(rows)).toEqual([
      'type:action',
      'type:goal',
      'custom:alpha',
      'custom:alphabet',
      'custom:beta',
      'custom:gamma ray',
    ]);
    expect(rows.find((r) => r.key === 'type:goal')).toEqual({
      key: 'type:goal',
      prop: 'type',
      label: 'Goal',
      color: '#387dc9',
      count: 2,
    });
  });

  it('treats whitespace-only text as no query', () => {
    for (const input of [' ', '   ', '\t', '\u00a0', '\ufeff', ' \u00a0\t ']) {
      expect(diff(BOARD, keysOf(), input)).toHaveLength(6);
    }
  });

  it('returns an empty list for a board without tags or cards', () => {
    expect(diff([], keysOf(), '')).toEqual([]);
    expect(diff([card([])], keysOf(), 'x')).toEqual([]);
  });
});

describe('filterOptions: active filters are left out', () => {
  it('drops the tags whose key is in the set', () => {
    const rows = diff(BOARD, keysOf('type:goal', 'custom:beta'), '');
    expect(keysOfRows(rows)).toEqual([
      'type:action',
      'custom:alpha',
      'custom:alphabet',
      'custom:gamma ray',
    ]);
  });

  it('ignores keys of tags that no longer exist', () => {
    expect(diff(BOARD, keysOf('custom:gone', 'type:'), '')).toHaveLength(6);
  });

  it('is empty when every tag is already a filter', () => {
    const all = keysOf(
      'type:action',
      'type:goal',
      'custom:alpha',
      'custom:alphabet',
      'custom:beta',
      'custom:gamma ray',
    );
    expect(diff(BOARD, all, '')).toEqual([]);
    expect(diff(BOARD, all, 'alpha')).toEqual([]);
  });

  it('compares keys exactly (a key with other case or spaces does not hide the tag)', () => {
    expect(
      diff(BOARD, keysOf('Custom:alpha', 'custom: alpha', 'custom:Alpha'), 'alpha'),
    ).toHaveLength(2);
  });
});

describe('filterOptions: the query', () => {
  it('keeps tags whose label contains the text, anywhere in the label', () => {
    expect(keysOfRows(diff(BOARD, keysOf(), 'alpha'))).toEqual(['custom:alpha', 'custom:alphabet']);
    expect(keysOfRows(diff(BOARD, keysOf(), 'bet'))).toEqual(['custom:alphabet', 'custom:beta']);
    expect(keysOfRows(diff(BOARD, keysOf(), 'ray'))).toEqual(['custom:gamma ray']);
    expect(keysOfRows(diff(BOARD, keysOf(), 'a'))).toHaveLength(6);
    expect(keysOfRows(diff(BOARD, keysOf(), 'o'))).toEqual(['type:action', 'type:goal']);
  });

  it('is case-insensitive on both sides', () => {
    expect(diff(BOARD, keysOf(), 'ALPHA')).toHaveLength(2);
    expect(diff(BOARD, keysOf(), 'AlPhA')).toHaveLength(2);
    expect(diff(BOARD, keysOf(), 'GOAL')).toHaveLength(1);
  });

  it('trims the text before searching, and only the outside of it', () => {
    expect(diff(BOARD, keysOf(), '  alpha  ')).toHaveLength(2);
    expect(diff(BOARD, keysOf(), '\talpha\u00a0')).toHaveLength(2);
    expect(diff(BOARD, keysOf(), 'gamma ray')).toHaveLength(1);
    expect(diff(BOARD, keysOf(), ' gamma  ray ')).toHaveLength(0);
  });

  it('searches the label, not the prop or the key', () => {
    expect(diff(BOARD, keysOf(), 'type')).toEqual([]);
    expect(diff(BOARD, keysOf(), 'custom')).toEqual([]);
    expect(diff(BOARD, keysOf(), 'custom:alpha')).toEqual([]);
    expect(diff([card([tag('custom', 'my type')])], keysOf(), 'type')).toHaveLength(1);
  });

  it('matches a padded label once, however many spellings of it the board has', () => {
    const cards = [card([tag('custom', '  Foo  ')]), card([tag('custom', 'FOO')])];
    expect(diff(cards, keysOf(), 'foo')).toHaveLength(1);
    expect(diff(cards, keysOf(), ' o')).toHaveLength(1);
  });

  it('returns an empty list when nothing matches', () => {
    expect(diff(BOARD, keysOf(), 'zzz')).toEqual([]);
  });

  it('is a plain substring test: no regex, no wildcard, no accent folding', () => {
    const cards = [
      card([
        tag('custom', 'a.b'),
        tag('custom', 'axb'),
        tag('custom', 'école'),
        tag('custom', 'ecole'),
      ]),
    ];
    expect(diff(cards, keysOf(), 'a.b')).toHaveLength(1);
    expect(diff(cards, keysOf(), '.')).toHaveLength(1);
    expect(diff(cards, keysOf(), '*')).toHaveLength(0);
    expect(diff(cards, keysOf(), '(')).toHaveLength(0);
    expect(diff(cards, keysOf(), 'ecole')).toHaveLength(1);
    expect(diff(cards, keysOf(), 'école')).toHaveLength(1);
    expect(diff(cards, keysOf(), 'e\u0301cole')).toHaveLength(0);
  });

  it('lower-cases like toLowerCase does for special letters', () => {
    const cards = [
      card([
        tag('custom', 'İstanbul'),
        tag('custom', 'ǅungla'),
        tag('custom', 'STRASSE'),
        tag('custom', 'straße'),
      ]),
    ];
    for (const q of ['i', 'İ', 'i\u0307', 'ǆ', 'Ǆ', 'ǅ', 'ss', 'ß', 'STRASSE', 'straße']) {
      diff(cards, keysOf(), q, q);
    }
  });

  it('can be a hash number text and still search labels', () => {
    const cards = [card([tag('custom', '#5'), tag('custom', 'sprint #5.2'), tag('custom', 'v5')])];
    expect(diff(cards, keysOf(), '#5')).toHaveLength(2);
    expect(diff(cards, keysOf(), '5')).toHaveLength(3);
    expect(diff(cards, keysOf(), '#5.')).toHaveLength(1);
  });

  it('applies the query after removing active filters', () => {
    expect(keysOfRows(diff(BOARD, keysOf('custom:alpha'), 'alpha'))).toEqual(['custom:alphabet']);
  });
});

describe('filterOptions: messy input (result or error name must match v1)', () => {
  it('throws for a label that is not a string, even if the filter would hide it', () => {
    diff([card([{ prop: 'custom', label: undefined }])], keysOf('custom:a'), '');
    diff([card([{ prop: 'custom', label: 5 }])], keysOf(), 'x');
  });

  it('throws for a card without a tags list', () => {
    diff([{ id: 'x' }], keysOf(), '');
    diff([null], keysOf(), 'a');
  });

  it('does not change its arguments', () => {
    const cards = deepFreeze([card([tag('custom', ' B '), tag('custom', 'a')])]);
    const keys = keysOf('custom:b');
    diff(cards, keys, ' A ');
    expect([...keys]).toEqual(['custom:b']);
  });

  it('returns fresh rows each call', () => {
    const cards = [card([tag('custom', 'a')])];
    const first = diff(cards, keysOf(), '');
    const second = diff(cards, keysOf(), '');
    expect(first[0]).not.toBe(second[0]);
  });
});

describe('filterOptions: generated boards', () => {
  it('agrees with v1 on 300 seeded messy boards and three box texts each (rows, order, or error name)', () => {
    let nonEmpty = 0;
    let narrowed = 0;
    let hidden = 0;
    let throws = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const scene = genScene(seed);
      const rng = makeRng(seed * 7919);
      const all = runBoth(v1(), { ...scene, keys: new Set(), input: '' }).boardTags();
      // The text the user typed, an empty box, and a piece of a real label in a random case.
      const texts = [scene.input, ''];
      if ('ok' in all.want) {
        const rows = all.want.ok as Row[];
        const label = rows.length ? (rng.pick(rows) as Row).label : 'x';
        const start = rng.int(label.length);
        const piece = label.slice(start, start + 1 + rng.int(4));
        texts.push(rng.chance(0.5) ? piece.toUpperCase() : piece);
      }
      for (const input of texts) {
        const pair = runBoth(v1(), { ...scene, input }).filterOptions();
        const value = expectSame(pair, `seed ${seed} input ${JSON.stringify(input)}`);
        if ('threw' in pair.want) {
          throws++;
          continue;
        }
        const rows = value as Row[];
        if (rows.length) nonEmpty++;
        if ('ok' in all.want) {
          const total = (all.want.ok as Row[]).length;
          if (rows.length < total && input.trim() !== '') narrowed++;
          if ((all.want.ok as Row[]).some((r) => scene.keys.has(r.key))) hidden++;
        }
      }
    }
    expect(nonEmpty).toBeGreaterThan(300);
    expect(narrowed).toBeGreaterThan(100);
    expect(hidden).toBeGreaterThan(100);
    expect(throws).toBeGreaterThan(5);
  });
});

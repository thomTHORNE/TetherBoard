// clean(): hand-picked differential cases, one group per rule of v1's
// clean() (reference/v1.html 709-773, rules in docs/architecture/v1-map.md
// 6.1). Every case runs against v1 on a plain and on a deep-frozen input;
// results are compared as JSON text (key order) and as an exact shape (-0,
// NaN, undefined-valued keys).
import { describe, expect, it } from 'vitest';
import { clean as cleanImpl } from '../../../src/schema/clean';
import { compareClean, compareCleanMade, expectSameOutcome, shape, useV1 } from './helpers';

// Typed loosely on purpose: the tests feed it messy input and read the result
// as plain data.
const clean: (src: unknown) => unknown = cleanImpl;

const v1 = useV1();

type Out = {
  cards: Record<string, unknown>[];
  seq: number;
  frames: Record<string, unknown>[];
  links: Record<string, unknown>[];
};

/** Differential check of `input` on both a plain and a frozen copy; returns v1's result. */
function run(input: unknown): Out {
  const plain = compareClean(clean, v1().fn.clean, input, false);
  const frozen = compareClean(clean, v1().fn.clean, input, true);
  expect(shape(frozen)).toBe(shape(plain));
  return plain as Out;
}

type Case = [name: string, input: unknown];

const withCard = (extra: Record<string, unknown>): unknown => ({
  cards: [{ id: 'a', ...extra }],
});

const keys = (o: unknown): string[] => Object.keys(o as object);

describe('top level', () => {
  const cases: Case[] = [
    ['undefined', undefined],
    ['null', null],
    ['0', 0],
    ['5', 5],
    ['true', true],
    ['empty string', ''],
    ['a string', 'cards'],
    ['an empty array', []],
    ['an array holding a board', [{ cards: [{ id: 'a' }] }]],
    ['an empty object', {}],
    ['cards null', { cards: null }],
    ['cards an object', { cards: { 0: { id: 'a' } } }],
    ['cards array-like', { cards: { length: 1, 0: { id: 'a' } } }],
    ['cards a string', { cards: 'abc' }],
    ['cards a number', { cards: 5 }],
    ['links not an array, frames not an array', { cards: [{ id: 'a' }], links: 'x', frames: 7 }],
    ['links an object', { cards: [{ id: 'a' }, { id: 'b' }], links: { id: 'l', a: 'a', b: 'b' } }],
    ['frames an object', { cards: [{ id: 'a' }], frames: { id: 'f', cards: ['a'] } }],
    ['extra keys are dropped', { cards: [], extra: 1, name: 'n', createdAt: 5, view: {} }],
    [
      'input key order does not decide output key order',
      { links: [], frames: [], seq: 3, cards: [{ id: 'a' }] },
    ],
  ];

  it.each(cases)('%s', (_n, input) => {
    run(input);
  });

  it('output keys are cards, seq, frames, links', () => {
    const out = run({ links: [], frames: [], seq: 3, cards: [] });
    expect(keys(out)).toEqual(['cards', 'seq', 'frames', 'links']);
  });

  it('an empty board', () => {
    expect(JSON.stringify(clean({}))).toBe('{"cards":[],"seq":0,"frames":[],"links":[]}');
    expect(JSON.stringify(clean(null))).toBe('{"cards":[],"seq":0,"frames":[],"links":[]}');
  });
});

describe('seq', () => {
  const seqs: unknown[] = [
    undefined,
    null,
    0,
    -0,
    1,
    5,
    2.9,
    0.4,
    -3,
    '5',
    ' 6 ',
    '7.9',
    'abc',
    '',
    NaN,
    Infinity,
    -Infinity,
    true,
    false,
    [4],
    [],
    {},
    1e21,
    '0x10',
  ];
  it.each(seqs.map((s): Case => [`seq ${shape(s)}`, { cards: [], seq: s }]))('%s', (_n, input) => {
    run(input);
  });

  it('is floored and never negative', () => {
    expect(run({ cards: [], seq: 2.9 }).seq).toBe(2);
    expect(run({ cards: [], seq: -3 }).seq).toBe(0);
  });

  it('is raised to the highest kept card number', () => {
    expect(
      run({
        seq: 2,
        cards: [
          { id: 'a', num: 9 },
          { id: 'b', num: 4 },
        ],
      }).seq,
    ).toBe(9);
  });

  it('is incremented once per card that needs a number', () => {
    expect(run({ seq: 2, cards: [{ id: 'a' }, { id: 'b' }, { id: 'c', num: 5 }] }).seq).toBe(7);
  });
});

describe('cards: which items are kept', () => {
  const cases: Case[] = [
    [
      'null, undefined, 0, strings, true, arrays',
      { cards: [null, undefined, 0, 'a', true, [], false, ''] },
    ],
    ['objects without an id', { cards: [{}, { title: 'x' }] }],
    [
      'id undefined, null, number, boolean, object, array',
      {
        cards: [
          { id: undefined },
          { id: null },
          { id: 5 },
          { id: true },
          { id: {} },
          { id: ['a'] },
        ],
      },
    ],
    ['empty-string id is kept', { cards: [{ id: '' }] }],
    ['odd string ids are kept as they are', { cards: [{ id: ' a ' }, { id: 'A' }, { id: '😀' }] }],
    [
      'duplicate ids are not removed',
      {
        cards: [
          { id: 'a', title: '1' },
          { id: 'a', title: '2' },
        ],
      },
    ],
    ['order is kept', { cards: [{ id: 'c' }, { id: 'a' }, { id: 'b' }] }],
    ['extra card fields are dropped', { cards: [{ id: 'a', extra: 1, nested: { a: [1] } }] }],
    ['a card that is an array with an id property', { cards: [Object.assign([], { id: 'a' })] }],
  ];
  it.each(cases)('%s', (_n, input) => {
    run(input);
  });

  it('a sparse cards array skips the holes', () => {
    const make = () => ({ cards: [, { id: 'a' }, , { id: 'b' }] });
    const got = compareCleanMade(clean, v1().fn.clean, make) as Out;
    expect(got.cards.map((c) => c.id)).toEqual(['a', 'b']);
  });
});

describe('cards: x, y', () => {
  const values: unknown[] = [
    undefined,
    null,
    0,
    -0,
    1,
    -1,
    1.4,
    1.5,
    2.5,
    -1.5,
    -2.5,
    0.5,
    -0.5,
    0.4,
    -0.4,
    1e21,
    NaN,
    Infinity,
    -Infinity,
    '12',
    ' 7 ',
    '12px',
    '1e3',
    '0x10',
    '-3',
    '',
    'abc',
    true,
    false,
    [],
    [3],
    [1, 2],
    {},
    { a: 1 },
  ];
  it.each(values.map((v): Case => [`x and y ${shape(v)}`, withCard({ x: v, y: v })]))(
    '%s',
    (_n, input) => {
      run(input);
    },
  );

  it('rounds half up (Math.round)', () => {
    const c = run(withCard({ x: 2.5, y: -2.5 })).cards[0]!;
    expect([c.x, c.y]).toEqual([3, -2]);
  });

  it('missing coordinates become 0', () => {
    const c = run({ cards: [{ id: 'a' }] }).cards[0]!;
    expect([c.x, c.y]).toEqual([0, 0]);
  });
});

describe('cards: title, desc, done', () => {
  const values: unknown[] = [
    undefined,
    null,
    0,
    1,
    -0,
    NaN,
    false,
    true,
    '',
    ' ',
    'text',
    'x'.repeat(2000),
    5,
    3.5,
    ['a', 'b'],
    [],
    {},
    { a: 1 },
    '<script>',
    'ünï 😀',
  ];
  it.each(
    values.map((v): Case => [
      `title, desc, done ${shape(v)}`,
      withCard({ title: v, desc: v, done: v }),
    ]),
  )('%s', (_n, input) => {
    run(input);
  });

  it('keeps long text uncut and falsy values as empty text', () => {
    const c = run(withCard({ title: 'x'.repeat(2000), desc: 0, done: 'false' })).cards[0]!;
    expect((c.title as string).length).toBe(2000);
    expect(c.desc).toBe('');
    expect(c.done).toBe(true);
  });

  it('an object with its own toString is turned into text through String()', () => {
    const make = () => ({
      cards: [{ id: 'a', title: { toString: () => 'custom' }, desc: [1, [2, 3]] }],
    });
    const got = compareCleanMade(clean, v1().fn.clean, make) as Out;
    expect(got.cards[0]!.title).toBe('custom');
    expect(got.cards[0]!.desc).toBe('1,2,3');
  });
});

describe('cards: w and h', () => {
  const widths: unknown[] = [
    undefined,
    null,
    0,
    -0,
    -5,
    0.4,
    1,
    100,
    199,
    199.5,
    200,
    200.4,
    264,
    300.5,
    719.5,
    720,
    720.4,
    721,
    1000,
    1399.5,
    1400,
    1401,
    5000,
    1e21,
    NaN,
    Infinity,
    -Infinity,
    '0',
    '300',
    ' 400 ',
    '12px',
    'abc',
    '',
    true,
    false,
    [],
    [500],
    {},
  ];
  const plain = widths.map((v): Case => [
    `w and h ${shape(v)} on a plain card`,
    withCard({ w: v, h: v }),
  ]);
  const withImage = widths.map((v): Case => [
    `w ${shape(v)} on an image card`,
    withCard({ w: v, h: v, image: { asset: 'asset-1', w: 10, h: 10 } }),
  ]);
  it.each([...plain, ...withImage])('%s', (_n, input) => {
    run(input);
  });

  it('w is clamped to [200, 720], or [200, 1400] with an image', () => {
    const w = (extra: Record<string, unknown>) => run(withCard(extra)).cards[0]!.w;
    expect(w({ w: 50 })).toBe(200);
    expect(w({ w: 5000 })).toBe(720);
    expect(w({ w: 5000, image: { asset: 'x' } })).toBe(1400);
    expect(w({ w: 0 })).toBeUndefined();
    expect(w({ w: -4 })).toBeUndefined();
  });

  it('the image cap tests the raw image, even when the image is then dropped', () => {
    for (const image of ['str', true, { asset: '' }, { asset: 5 }, { w: 1 }, [1]]) {
      const c = run(withCard({ w: 1000, image })).cards[0]!;
      expect(c.w).toBe(1000);
      expect('image' in c).toBe(false);
    }
  });

  it('h has no minimum or maximum, and a tiny positive h rounds to 0 but stays', () => {
    const h = (v: unknown) => run(withCard({ h: v })).cards[0]!;
    expect(h(5000).h).toBe(5000);
    expect(h(2).h).toBe(2);
    expect(h(0.4).h).toBe(0);
    expect('h' in h(0.4)).toBe(true);
    expect('h' in h(0)).toBe(false);
  });
});

describe('cards: num and seq', () => {
  const cases: Case[] = [
    ['no numbers: numbered 1, 2, 3 in order', { cards: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }],
    [
      'numbers kept',
      {
        cards: [
          { id: 'a', num: 3 },
          { id: 'b', num: 1 },
          { id: 'c', num: 2 },
        ],
      },
    ],
    ['fraction is floored', { cards: [{ id: 'a', num: 2.9 }] }],
    ['0.5 floors to 0: treated as missing', { cards: [{ id: 'a', num: 0.5 }, { id: 'b' }] }],
    [
      'zero, negative, NaN, text are missing',
      {
        cards: [
          { id: 'a', num: 0 },
          { id: 'b', num: -2 },
          { id: 'c', num: NaN },
          { id: 'd', num: 'x' },
          { id: 'e', num: null },
        ],
      },
    ],
    [
      'numeric string',
      {
        cards: [
          { id: 'a', num: '4' },
          { id: 'b', num: ' 2 ' },
        ],
      },
    ],
    ['true counts as 1', { cards: [{ id: 'a', num: true }] }],
    ['array of one number', { cards: [{ id: 'a', num: [6] }] }],
    ['Infinity', { cards: [{ id: 'a', num: Infinity }, { id: 'b' }] }],
    [
      'duplicate numbers: later cards are renumbered',
      {
        cards: [
          { id: 'a', num: 2 },
          { id: 'b', num: 2 },
          { id: 'c', num: 2 },
        ],
      },
    ],
    [
      'duplicates that differ only by the fraction',
      {
        cards: [
          { id: 'a', num: 2.1 },
          { id: 'b', num: 2.9 },
        ],
      },
    ],
    [
      'seq above every number: new numbers continue from seq',
      {
        seq: 10,
        cards: [{ id: 'a', num: 1 }, { id: 'b' }],
      },
    ],
    ['seq below a number: seq is raised', { seq: 1, cards: [{ id: 'a', num: 8 }, { id: 'b' }] }],
    [
      'a missing number takes seq+1 after all kept numbers are known',
      {
        cards: [{ id: 'a' }, { id: 'b', num: 5 }, { id: 'c' }],
      },
    ],
    [
      'a duplicate keeps the first holder even when later in the list is lower',
      {
        cards: [
          { id: 'a', num: 5 },
          { id: 'b', num: 1 },
          { id: 'c', num: 5 },
        ],
      },
    ],
    [
      'duplicate card ids with numbers',
      {
        cards: [
          { id: 'a', num: 1 },
          { id: 'a', num: 1 },
        ],
      },
    ],
  ];
  it.each(cases)('%s', (_n, input) => {
    run(input);
  });

  it('numbers renumbered in list order after the kept ones', () => {
    const out = run({
      cards: [{ id: 'a' }, { id: 'b', num: 5 }, { id: 'c', num: 5 }, { id: 'd' }],
    });
    expect(out.cards.map((c) => c.num)).toEqual([6, 5, 7, 8]);
    expect(out.seq).toBe(8);
  });

  describe('key order of num (persisted behaviour)', () => {
    it('with a number: after w/h and before image', () => {
      const c = run(withCard({ w: 300, h: 100, num: 3, image: { asset: 'x' }, marks: [], mseq: 1 }))
        .cards[0]!;
      expect(keys(c)).toEqual([
        'id',
        'x',
        'y',
        'title',
        'desc',
        'done',
        'tags',
        'w',
        'h',
        'num',
        'image',
        'marks',
        'mseq',
      ]);
    });

    it('a plain card that needed a number: num last', () => {
      const c = run(withCard({ w: 300 })).cards[0]!;
      expect(keys(c)).toEqual(['id', 'x', 'y', 'title', 'desc', 'done', 'tags', 'w', 'num']);
    });

    it('an image card that needed a number: num after mseq', () => {
      for (const extra of [{}, { num: 0 }, { num: 'x' }]) {
        const c = run(withCard({ image: { asset: 'x' }, ...extra })).cards[0]!;
        expect(keys(c)).toEqual([
          'id',
          'x',
          'y',
          'title',
          'desc',
          'done',
          'tags',
          'image',
          'marks',
          'mseq',
          'num',
        ]);
      }
    });

    it('an image card whose number duplicates an earlier one: num after mseq', () => {
      const out = run({
        cards: [
          { id: 'a', num: 1 },
          { id: 'b', num: 1, image: { asset: 'x' } },
        ],
      });
      expect(keys(out.cards[1])).toEqual([
        'id',
        'x',
        'y',
        'title',
        'desc',
        'done',
        'tags',
        'image',
        'marks',
        'mseq',
        'num',
      ]);
    });

    it('cleaning the result again moves num before image (clean is not string-idempotent)', () => {
      const first = run(withCard({ image: { asset: 'x' } }));
      const second = run(first);
      expect(keys(second.cards[0])).toEqual([
        'id',
        'x',
        'y',
        'title',
        'desc',
        'done',
        'tags',
        'num',
        'image',
        'marks',
        'mseq',
      ]);
      expect(JSON.stringify(second)).not.toBe(JSON.stringify(first));
    });
  });
});

describe('cards: tags', () => {
  const tag = (extra: Record<string, unknown>): Record<string, unknown> => ({ id: 't', ...extra });
  const tagged = (...tags: unknown[]): unknown => withCard({ tags });

  const cases: Case[] = [
    ['tags missing', withCard({})],
    ['tags null', withCard({ tags: null })],
    ['tags a string', withCard({ tags: 'type' })],
    ['tags an object', withCard({ tags: { id: 't', label: 'Goal' } })],
    ['tags array-like', withCard({ tags: { length: 1, 0: { id: 't' } } })],
    ['tag items that are not objects', tagged(null, undefined, 0, 'x', true, [], false)],
    [
      'tags without a string id',
      tagged({ label: 'a' }, { id: 5, label: 'b' }, { id: null }, { id: ['t'] }),
    ],
    ['an empty tag keeps defaults', tagged({ id: 't' })],
    ['extra tag fields are dropped', tagged(tag({ label: 'x', extra: 1, count: 3 }))],
    ['duplicate tag ids are kept', tagged(tag({ label: 'a' }), tag({ label: 'b' }))],

    // labels
    ['label number', tagged(tag({ label: 5 }))],
    ['label 0 is empty text', tagged(tag({ label: 0 }))],
    [
      'label null, false, NaN',
      tagged(tag({ label: null }), tag({ id: 'u', label: false }), tag({ id: 'v', label: NaN })),
    ],
    ['label array', tagged(tag({ label: ['a', 'b'] }))],
    ['label object', tagged(tag({ label: {} }))],
    ['label padded is kept as is (custom)', tagged(tag({ label: '  urgent  ' }))],
    ['blank label is kept (custom)', tagged(tag({ label: '   ' }), tag({ id: 'u', label: '' }))],
    ['label long', tagged(tag({ label: 'x'.repeat(500) }))],

    // type resolution
    ['prop type, canonical label', tagged(tag({ prop: 'type', label: 'Goal', color: '#ff0000' }))],
    [
      'prop type, other case and padding is normalised',
      tagged(tag({ prop: 'type', label: '  oPeN qUeStIoN ' })),
    ],
    [
      'prop type, unknown label becomes custom',
      tagged(tag({ prop: 'type', label: 'Whatever', color: '#112233' })),
    ],
    ['prop type, empty label becomes custom', tagged(tag({ prop: 'type', label: '' }))],
    ['prop type, no label becomes custom', tagged(tag({ prop: 'type' }))],
    [
      'prop custom, known label stays custom',
      tagged(tag({ prop: 'custom', label: 'Goal', color: '#112233' })),
    ],
    ['prop missing, known label becomes a type', tagged(tag({ label: 'risk', color: '#112233' }))],
    ['prop missing, unknown label is custom', tagged(tag({ label: 'urgent' }))],
    ['prop null, known label becomes a type', tagged(tag({ prop: null, label: 'Branch' }))],
    [
      'prop odd (weird, Type, 5, empty), known label becomes a type',
      tagged(tag({ id: 't1', prop: 'weird', label: 'Goal' })),
    ],
    [
      'prop Type (capital) is not "type": known label still becomes a type',
      tagged(tag({ prop: 'Type', label: 'Action' })),
    ],
    ['prop 5, unknown label is custom', tagged(tag({ prop: 5, label: 'zzz' }))],
    [
      'each type name',
      tagged(
        ...[
          'Goal',
          'Action',
          'Open question',
          'Decision',
          'Assumption',
          'Risk',
          'Context',
          'Branch',
        ].map((label, i) => tag({ id: `t${i}`, prop: 'custom', label })),
      ),
    ],
    [
      'type tag colour is replaced by the type colour',
      tagged(tag({ prop: 'type', label: 'Decision', color: 'bad' })),
    ],

    // only one type tag per card
    [
      'second type tag is dropped',
      tagged(
        tag({ id: 't1', prop: 'type', label: 'Goal' }),
        tag({ id: 't2', prop: 'type', label: 'Risk' }),
      ),
    ],
    [
      'second type tag, no prop, is dropped',
      tagged(tag({ id: 't1', label: 'Goal' }), tag({ id: 't2', label: 'Risk' })),
    ],
    [
      'type, then a known label with prop custom: both kept',
      tagged(
        tag({ id: 't1', prop: 'type', label: 'Goal' }),
        tag({ id: 't2', prop: 'custom', label: 'Risk' }),
      ),
    ],
    [
      'custom first, then type',
      tagged(
        tag({ id: 't1', prop: 'custom', label: 'Goal' }),
        tag({ id: 't2', prop: 'type', label: 'Risk' }),
      ),
    ],
    [
      'the type tag is not moved to the front',
      tagged(
        tag({ id: 't1', label: 'x' }),
        tag({ id: 't2', prop: 'type', label: 'Goal' }),
        tag({ id: 't3', label: 'y' }),
      ),
    ],
    [
      'a dropped type tag does not block an unknown type-prop tag',
      tagged(
        tag({ id: 't1', prop: 'type', label: 'Goal' }),
        tag({ id: 't2', prop: 'type', label: 'Risk' }),
        tag({ id: 't3', prop: 'type', label: 'nope' }),
      ),
    ],
    [
      'three known type tags: only the first stays',
      tagged(
        tag({ id: 't1', label: 'Context' }),
        tag({ id: 't2', label: 'Goal' }),
        tag({ id: 't3', prop: 'type', label: 'Risk' }),
      ),
    ],
    [
      'a tag dropped for lacking an id does not count as the card type',
      tagged({ label: 'Goal', prop: 'type' }, tag({ id: 't2', label: 'Risk' })),
    ],
  ];
  it.each(cases)('%s', (_n, input) => {
    run(input);
  });

  describe('colour', () => {
    const colors: unknown[] = [
      '#7d7a75',
      '#ABCDEF',
      '#AbCdEf',
      '#000000',
      '#ffffff',
      '#abc',
      '#abcd',
      '#abcdeff',
      '#12345g',
      'abcdef',
      '#abcdef ',
      ' #abcdef',
      '#abcdef\n',
      '\n#abcdef',
      'red',
      'rgb(0,0,0)',
      '',
      0,
      5,
      null,
      undefined,
      true,
      ['#aabbcc'],
      ['#aa', 'bbcc'],
      [],
      {},
      { toString: () => '#aabbcc' },
    ];
    const make = (color: unknown) => () => ({
      cards: [{ id: 'a', tags: [{ id: 't', prop: 'custom', label: 'x', color }] }],
    });
    it.each(colors.map((c): [string, unknown] => [shape(c), c]))(
      'custom tag colour %s',
      (_n, color) => {
        compareCleanMade(clean, v1().fn.clean, make(color));
      },
    );

    it('a valid colour keeps its case; anything else becomes the first palette colour', () => {
      const out = (color: unknown) =>
        (
          run({ cards: [{ id: 'a', tags: [{ id: 't', prop: 'custom', label: 'x', color }] }] })
            .cards[0]!.tags as { color: string }[]
        )[0]!.color;
      expect(out('#ABCDEF')).toBe('#ABCDEF');
      expect(out('#abc')).toBe('#7d7a75');
      expect(out(undefined)).toBe('#7d7a75');
    });
  });

  it('a Symbol colour throws like v1 (RegExp.test on a Symbol)', () => {
    const make = () => ({
      cards: [{ id: 'a', tags: [{ id: 't', label: 'x', color: Symbol('c') }] }],
    });
    expectSameOutcome(
      () => clean(make()),
      () => v1().fn.clean(make()),
    );
  });

  it('key order of a tag is id, prop, label, color', () => {
    const t = (
      run(tagged(tag({ color: '#ABCDEF', label: 'x', prop: 'custom' }))).cards[0]!.tags as object[]
    )[0]!;
    expect(keys(t)).toEqual(['id', 'prop', 'label', 'color']);
  });
});

describe('cards: image, marks, mseq', () => {
  const img = (extra: Record<string, unknown> = {}) => ({ asset: 'asset-1', ...extra });
  const cases: Case[] = [
    ['image missing', withCard({})],
    [
      'image null, 0, "", false',
      {
        cards: [
          { id: 'a', image: null },
          { id: 'b', image: 0 },
          { id: 'c', image: '' },
          { id: 'd', image: false },
        ],
      },
    ],
    [
      'image a string or true or array',
      {
        cards: [
          { id: 'a', image: 'asset-1' },
          { id: 'b', image: true },
          { id: 'c', image: ['asset-1'] },
        ],
      },
    ],
    ['asset missing', withCard({ image: { w: 10, h: 10 } })],
    ['asset empty', withCard({ image: { asset: '', w: 10, h: 10 } })],
    ['asset a number', withCard({ image: { asset: 5, w: 10, h: 10 } })],
    ['asset an array', withCard({ image: { asset: ['a'] } })],
    ['asset exactly 200 characters', withCard({ image: { asset: 'z'.repeat(200) } })],
    ['asset 201 characters is cut to 200', withCard({ image: { asset: 'z'.repeat(201) } })],
    ['asset 500 characters', withCard({ image: { asset: 'z'.repeat(500) } })],
    ['asset local:<key>', withCard({ image: { asset: 'local:abc123', w: 640, h: 480 } })],
    ['image w/h missing', withCard({ image: img() })],
    ['image w/h numbers', withCard({ image: img({ w: 640, h: 480 }) })],
    ['image w/h fractions round', withCard({ image: img({ w: 640.5, h: 479.4 }) })],
    ['image w/h negative become 0', withCard({ image: img({ w: -5, h: -0.6 }) })],
    ['image w/h -0.4 become +0', withCard({ image: img({ w: -0.4, h: -0.4 }) })],
    ['image w/h text', withCard({ image: img({ w: '12', h: '12px' }) })],
    ['image w/h NaN, null, undefined', withCard({ image: img({ w: NaN, h: null }) })],
    ['image w/h Infinity', withCard({ image: img({ w: Infinity, h: -Infinity }) })],
    [
      'image extra fields are dropped',
      withCard({ image: img({ w: 1, h: 1, mime: 'image/png', url: 'x' }) }),
    ],
    [
      'marks without an image are dropped, with mseq',
      withCard({ marks: [{ id: 'p', n: 1 }], mseq: 4 }),
    ],
    [
      'marks with an invalid image are dropped',
      withCard({ image: { asset: '' }, marks: [{ id: 'p', n: 1 }], mseq: 4 }),
    ],
    ['image without marks gets empty marks and mseq 0', withCard({ image: img() })],
    [
      'marks null, string, object',
      {
        cards: [
          { id: 'a', image: img(), marks: null },
          { id: 'b', image: img(), marks: 'x' },
          { id: 'c', image: img(), marks: { id: 'p' } },
        ],
      },
    ],
    [
      'mseq variants',
      {
        cards: [
          undefined,
          null,
          0,
          -0,
          -3,
          2.9,
          5,
          '7',
          ' 8 ',
          'x',
          NaN,
          Infinity,
          true,
          [9],
          {},
        ].map((m, i) => ({ id: `c${i}`, image: img(), mseq: m })),
      },
    ],
    [
      'mseq below the highest pin n is raised',
      withCard({ image: img(), mseq: 1, marks: [{ id: 'p', n: 6 }] }),
    ],
    [
      'mseq above all pins is kept',
      withCard({ image: img(), mseq: 20, marks: [{ id: 'p', n: 2 }, { id: 'q' }] }),
    ],
    [
      'mseq is only a number on an image card; a plain card has none',
      { cards: [{ id: 'a', mseq: 5 }] },
    ],
  ];
  it.each(cases)('%s', (_n, input) => {
    run(input);
  });

  describe('pins', () => {
    const pinned = (...marks: unknown[]): unknown => withCard({ image: { asset: 'x' }, marks });
    const pcases: Case[] = [
      ['items that are not objects', pinned(null, undefined, 0, 'p', true, [], false)],
      ['items without a string id', pinned({ n: 1 }, { id: 5 }, { id: null }, { id: ['p'] })],
      ['empty-string id is kept', pinned({ id: '', n: 1 })],
      ['duplicate pin ids are kept', pinned({ id: 'p', n: 1 }, { id: 'p', n: 2 })],
      ['extra fields are dropped', pinned({ id: 'p', n: 1, extra: 1, color: 'red' })],
      ['defaults for a bare pin', pinned({ id: 'p' })],

      ['distinct positive n kept', pinned({ id: 'a', n: 3 }, { id: 'b', n: 1 }, { id: 'c', n: 2 })],
      [
        'duplicate n: later ones renumbered after the highest',
        pinned({ id: 'a', n: 2 }, { id: 'b', n: 2 }, { id: 'c', n: 2 }),
      ],
      [
        'n zero, negative, NaN, text: renumbered in order',
        pinned(
          { id: 'a', n: 0 },
          { id: 'b', n: -2 },
          { id: 'c', n: NaN },
          { id: 'd', n: 'x' },
          { id: 'e', n: null },
          { id: 'f' },
        ),
      ],
      [
        'n fractions are floored: 0.5 becomes 0 (renumbered), 1.9 becomes 1',
        pinned({ id: 'a', n: 0.5 }, { id: 'b', n: 1.9 }, { id: 'c', n: 1.1 }),
      ],
      ['n numeric strings', pinned({ id: 'a', n: '2' }, { id: 'b', n: ' 3 ' })],
      ['n true is 1', pinned({ id: 'a', n: true }, { id: 'b', n: 1 })],
      ['n huge', pinned({ id: 'a', n: 1e21 }, { id: 'b' })],
      ['n Infinity', pinned({ id: 'a', n: Infinity }, { id: 'b' })],
      [
        'renumbering continues from mseq',
        withCard({
          image: { asset: 'x' },
          mseq: 10,
          marks: [{ id: 'a', n: 1 }, { id: 'b' }, { id: 'c', n: 1 }],
        }),
      ],
      [
        'renumbering continues from the highest n when mseq is lower',
        withCard({ image: { asset: 'x' }, mseq: 1, marks: [{ id: 'a', n: 7 }, { id: 'b' }] }),
      ],

      ['x, y inside', pinned({ id: 'a', n: 1, x: 0.25, y: 0.75 })],
      [
        'x, y clamped',
        pinned({ id: 'a', n: 1, x: -1, y: 2 }, { id: 'b', n: 2, x: 1.0001, y: -0.0001 }),
      ],
      ['x, y 0 and 1', pinned({ id: 'a', n: 1, x: 0, y: 1 })],
      ['x, y text', pinned({ id: 'a', n: 1, x: '0.3', y: 'abc' })],
      [
        'x, y NaN, null, undefined, true, array',
        pinned(
          { id: 'a', n: 1, x: NaN, y: null },
          { id: 'b', n: 2, x: undefined, y: true },
          { id: 'c', n: 3, x: [0.5], y: [] },
        ),
      ],
      ['x, y Infinity', pinned({ id: 'a', n: 1, x: Infinity, y: -Infinity })],
      ['x, y -0', pinned({ id: 'a', n: 1, x: -0, y: -0 })],

      ['note kept', pinned({ id: 'a', n: 1, note: 'hello' })],
      ['note exactly 500 characters', pinned({ id: 'a', n: 1, note: 'n'.repeat(500) })],
      ['note 501 characters is cut', pinned({ id: 'a', n: 1, note: 'n'.repeat(501) })],
      [
        'note falsy and odd values',
        pinned(
          { id: 'a', n: 1, note: 0 },
          { id: 'b', n: 2, note: null },
          { id: 'c', n: 3, note: 5 },
          { id: 'd', n: 4, note: ['x'] },
          { id: 'e', n: 5, note: {} },
        ),
      ],

      ['box: w and h given', pinned({ id: 'a', n: 1, x: 0.1, y: 0.2, w: 0.3, h: 0.4 })],
      ['box: only w', pinned({ id: 'a', n: 1, w: 0.3 })],
      ['box: only h', pinned({ id: 'a', n: 1, h: 0.3 })],
      [
        'box: w zero or negative',
        pinned(
          { id: 'a', n: 1, w: 0, h: 0.3 },
          { id: 'b', n: 2, w: -1, h: 0.3 },
          { id: 'c', n: 3, w: 0.3, h: -0.1 },
        ),
      ],
      ['box: w and h text', pinned({ id: 'a', n: 1, w: '0.3', h: '0.4' })],
      [
        'box: w and h NaN, null',
        pinned({ id: 'a', n: 1, w: NaN, h: 0.3 }, { id: 'b', n: 2, w: 0.3, h: null }),
      ],
      ['box: smaller than 0.01 becomes 0.01', pinned({ id: 'a', n: 1, w: 0.001, h: 0.002 })],
      [
        'box: larger than the room left from x, y',
        pinned({ id: 'a', n: 1, x: 0.8, y: 0.9, w: 0.5, h: 0.5 }),
      ],
      ['box: larger than 1', pinned({ id: 'a', n: 1, x: 0, y: 0, w: 5, h: 5 })],
      [
        'box: x near 1 leaves x + w over 1',
        pinned({ id: 'a', n: 1, x: 0.995, y: 0.995, w: 0.5, h: 0.5 }),
      ],
      ['box: x or y at 1', pinned({ id: 'a', n: 1, x: 1, y: 1, w: 0.5, h: 0.5 })],
      [
        'box: x or y clamped before the room is computed',
        pinned({ id: 'a', n: 1, x: 3, y: -3, w: 0.5, h: 0.5 }),
      ],
      ['box: Infinity', pinned({ id: 'a', n: 1, w: Infinity, h: Infinity })],
    ];
    it.each(pcases)('%s', (_n, input) => {
      run(input);
    });

    it('key order of a pin is id, n, x, y, note, then w, h', () => {
      const m = (
        run(pinned({ h: 0.2, w: 0.2, note: 'n', y: 0.1, x: 0.1, n: 1, id: 'p' })).cards[0]!
          .marks as object[]
      )[0]!;
      expect(keys(m)).toEqual(['id', 'n', 'x', 'y', 'note', 'w', 'h']);
      const bare = (run(pinned({ id: 'p' })).cards[0]!.marks as object[])[0]!;
      expect(keys(bare)).toEqual(['id', 'n', 'x', 'y', 'note']);
    });

    it('renumbers duplicates and zeros after the highest kept n, in list order', () => {
      const out = run(
        withCard({
          image: { asset: 'x' },
          mseq: 2,
          marks: [{ id: 'a', n: 4 }, { id: 'b', n: 4 }, { id: 'c' }, { id: 'd', n: 1 }],
        }),
      );
      const card = out.cards[0]!;
      expect((card.marks as { n: number }[]).map((m) => m.n)).toEqual([4, 5, 6, 1]);
      expect(card.mseq).toBe(6);
    });
  });
});

describe('frames', () => {
  const cards = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const frame = (extra: Record<string, unknown>) => ({ cards, frames: [{ id: 'f', ...extra }] });
  const cases: Case[] = [
    ['frames missing', { cards }],
    [
      'frame items that are not objects',
      { cards, frames: [null, undefined, 0, 'f', true, [], false] },
    ],
    [
      'frame without a string id',
      { cards, frames: [{}, { id: 5 }, { id: null }, { id: ['f'] }, { title: 'x' }] },
    ],
    ['empty-string id', frame({ id: '' })],
    [
      'duplicate frame ids are kept',
      {
        cards,
        frames: [
          { id: 'f', cards: ['a'] },
          { id: 'f', cards: ['b'] },
        ],
      },
    ],
    ['extra fields are dropped', frame({ extra: 1, color: 'red' })],
    ['defaults for a bare frame', frame({})],

    ['title short', frame({ title: 'Plan' })],
    ['title exactly 80 characters', frame({ title: 't'.repeat(80) })],
    ['title 81 characters is cut', frame({ title: 't'.repeat(81) })],
    [
      'title falsy and odd values',
      {
        cards,
        frames: [0, null, false, NaN, 5, true, ['a', 'b'], {}].map((t, i) => ({
          id: `f${i}`,
          title: t,
        })),
      },
    ],

    ['x, y rounded', frame({ x: 10.5, y: -10.5 })],
    ['x, y -0.4 become -0', frame({ x: -0.4, y: -0.4 })],
    [
      'x, y text, NaN, null, true',
      {
        cards,
        frames: ['12', 'x', NaN, null, true, [3], {}].map((v, i) => ({ id: `f${i}`, x: v, y: v })),
      },
    ],
    ['x, y Infinity', frame({ x: Infinity, y: -Infinity })],

    ['w, h given', frame({ w: 500, h: 400 })],
    [
      'w, h zero or missing use defaults 320 and 180',
      { cards, frames: [{ id: 'a', w: 0, h: 0 }, { id: 'b' }, { id: 'c', w: -0, h: -0 }] },
    ],
    ['w below 160, h below 100 are raised', frame({ w: 100, h: 50 })],
    ['w 159.5 rounds to 160, h 99.4 rounds to 99 then raised', frame({ w: 159.5, h: 99.4 })],
    ['w, h exactly at the minimum', frame({ w: 160, h: 100 })],
    ['w, h negative are raised, not defaulted', frame({ w: -500, h: -500 })],
    ['w, h fractions', frame({ w: 300.5, h: 200.4 })],
    ['w, h numeric strings', frame({ w: '500', h: ' 400 ' })],
    [
      'w, h NaN, text, null',
      {
        cards,
        frames: [NaN, 'abc', null, undefined, true, [250], {}].map((v, i) => ({
          id: `f${i}`,
          w: v,
          h: v,
        })),
      },
    ],
    ['w, h Infinity', frame({ w: Infinity, h: Infinity })],
    ['w, h huge', frame({ w: 1e9, h: 1e9 })],

    ['members kept in order', frame({ cards: ['c', 'a'] })],
    ['members that are not cards are dropped', frame({ cards: ['a', 'zz', 'b'] })],
    [
      'members that are not strings are dropped',
      frame({ cards: ['a', 5, null, undefined, {}, ['b'], true] }),
    ],
    ['the same member twice in one frame', frame({ cards: ['a', 'a', 'b', 'a'] })],
    [
      'cards null, string, object, number',
      {
        cards,
        frames: [null, 'ab', { 0: 'a', length: 1 }, 5].map((v, i) => ({ id: `f${i}`, cards: v })),
      },
    ],
    [
      'a card in two frames: the first frame wins',
      {
        cards,
        frames: [
          { id: 'f1', cards: ['a', 'b'] },
          { id: 'f2', cards: ['b', 'c'] },
        ],
      },
    ],
    [
      'a frame that lost all its cards stays',
      {
        cards,
        frames: [
          { id: 'f1', cards: ['a'] },
          { id: 'f2', cards: ['a'] },
        ],
      },
    ],
    [
      'a frame without a valid id does not claim cards',
      { cards, frames: [{ cards: ['a'] }, { id: 'f2', cards: ['a'] }] },
    ],
    [
      'members when a card id is duplicated',
      { cards: [{ id: 'a' }, { id: 'a' }], frames: [{ id: 'f', cards: ['a', 'a'] }] },
    ],
    ['members when the board has no cards', { frames: [{ id: 'f', cards: ['a'] }] }],
    [
      'member claims count even when the frame is later in the list than a dropped one',
      {
        cards,
        frames: [{ id: 'f1', cards: ['a'] }, 'junk', { id: 'f2', cards: ['a', 'b'] }],
      },
    ],
  ];
  it.each(cases)('%s', (_n, input) => {
    run(input);
  });

  it('key order of a frame is id, title, x, y, w, h, cards', () => {
    const f = run(frame({ cards: ['a'], h: 1, w: 1, y: 1, x: 1, title: 't' })).frames[0]!;
    expect(keys(f)).toEqual(['id', 'title', 'x', 'y', 'w', 'h', 'cards']);
  });
});

describe('links', () => {
  const cards = [
    {
      id: 'a',
      image: { asset: 'x' },
      marks: [
        { id: 'p1', n: 1 },
        { id: 'p2', n: 2 },
      ],
    },
    { id: 'b', image: { asset: 'y' }, marks: [{ id: 'q1', n: 1 }] },
    { id: 'c' },
  ];
  const link = (extra: Record<string, unknown>) => ({
    cards,
    links: [{ id: 'l', a: 'a', b: 'b', ...extra }],
  });
  const cases: Case[] = [
    ['links missing', { cards }],
    [
      'link items that are not objects',
      { cards, links: [null, undefined, 0, 'l', true, [], false] },
    ],
    [
      'link without a string id',
      {
        cards,
        links: [
          { a: 'a', b: 'b' },
          { id: 5, a: 'a', b: 'b' },
          { id: null, a: 'a', b: 'b' },
        ],
      },
    ],
    ['empty-string id', { cards, links: [{ id: '', a: 'a', b: 'b' }] }],
    ['a missing', { cards, links: [{ id: 'l', b: 'b' }] }],
    ['b missing', { cards, links: [{ id: 'l', a: 'a' }] }],
    ['a is not a card', { cards, links: [{ id: 'l', a: 'zz', b: 'b' }] }],
    ['b is not a card', { cards, links: [{ id: 'l', a: 'a', b: 'zz' }] }],
    [
      'a, b not strings',
      {
        cards,
        links: [
          { id: 'l', a: 5, b: 'b' },
          { id: 'm', a: 'a', b: ['b'] },
          { id: 'n', a: null, b: null },
        ],
      },
    ],
    ['self link is dropped', { cards, links: [{ id: 'l', a: 'a', b: 'a' }] }],
    [
      'link to a card that exists only by a dropped item',
      { cards: [{ id: 'a' }, { id: 5 }, null], links: [{ id: 'l', a: 'a', b: 5 }] },
    ],
    [
      'links between duplicate-id cards: ids exist, not self when a === b',
      { cards: [{ id: 'a' }, { id: 'a' }], links: [{ id: 'l', a: 'a', b: 'a' }] },
    ],
    [
      'duplicate link ids are kept',
      {
        cards,
        links: [
          { id: 'l', a: 'a', b: 'b' },
          { id: 'l', a: 'b', b: 'c' },
        ],
      },
    ],
    [
      'duplicate ends are kept',
      {
        cards,
        links: [
          { id: 'l1', a: 'a', b: 'b' },
          { id: 'l2', a: 'a', b: 'b' },
          { id: 'l3', a: 'b', b: 'a' },
        ],
      },
    ],
    [
      'order is kept',
      {
        cards,
        links: [
          { id: 'z', a: 'c', b: 'a' },
          { id: 'y', a: 'a', b: 'b' },
        ],
      },
    ],
    ['extra fields are dropped', link({ extra: 1, color: 'red', pa: {} })],

    [
      'dir forward, both, none',
      {
        cards,
        links: ['forward', 'both', 'none'].map((dir, i) => ({ id: `l${i}`, a: 'a', b: 'b', dir })),
      },
    ],
    [
      'dir missing, odd, wrong case, wrong type become none',
      {
        cards,
        links: [undefined, null, '', 'FORWARD', 'Both', 'backward', 5, true, ['forward'], {}].map(
          (dir, i) => ({ id: `l${i}`, a: 'a', b: 'b', dir }),
        ),
      },
    ],

    ['sides valid', link({ as: 'top', bs: 'left' })],
    [
      'each side name',
      {
        cards,
        links: ['top', 'right', 'bottom', 'left'].map((s, i) => ({
          id: `l${i}`,
          a: 'a',
          b: 'b',
          as: s,
          bs: s,
        })),
      },
    ],
    ['sides missing', link({})],
    [
      'sides invalid: case, empty, type',
      {
        cards,
        links: ['Top', '', 'center', 5, null, true, ['top'], {}].map((s, i) => ({
          id: `l${i}`,
          a: 'a',
          b: 'b',
          as: s,
          bs: s,
        })),
      },
    ],
    [
      'only as, only bs',
      {
        cards,
        links: [
          { id: 'l1', a: 'a', b: 'b', as: 'top' },
          { id: 'l2', a: 'a', b: 'b', bs: 'bottom' },
        ],
      },
    ],

    ['label kept', link({ label: 'depends on' })],
    ['label trimmed', link({ label: '   spaced out  ' })],
    ['label exactly 60 characters', link({ label: 'l'.repeat(60) })],
    ['label 61 characters is cut', link({ label: 'l'.repeat(61) })],
    ['label trimmed first, then cut', link({ label: '   ' + 'l'.repeat(70) })],
    [
      'label blank or empty is dropped',
      {
        cards,
        links: ['', ' ', '\t\n', ' '].map((label, i) => ({ id: `l${i}`, a: 'a', b: 'b', label })),
      },
    ],
    [
      'label not a string is dropped',
      {
        cards,
        links: [0, 5, true, null, ['x'], {}, undefined].map((label, i) => ({
          id: `l${i}`,
          a: 'a',
          b: 'b',
          label,
        })),
      },
    ],

    ['am on a, bm on b', link({ am: 'p1', bm: 'q1' })],
    ['am on the wrong card', link({ am: 'q1', bm: 'p1' })],
    ['am, bm pin does not exist', link({ am: 'nope', bm: 'nope' })],
    [
      'am, bm not strings',
      {
        cards,
        links: [5, null, ['p1'], {}, true, ''].map((v, i) => ({
          id: `l${i}`,
          a: 'a',
          b: 'b',
          am: v,
          bm: v,
        })),
      },
    ],
    [
      'am on a card without marks',
      {
        cards,
        links: [
          { id: 'l', a: 'c', b: 'c2', am: 'p1' },
          { id: 'l2', a: 'c', b: 'a', am: 'p1', bm: 'p1' },
        ],
      },
    ],
    [
      'am only, bm only',
      {
        cards,
        links: [
          { id: 'l1', a: 'a', b: 'b', am: 'p2' },
          { id: 'l2', a: 'a', b: 'b', bm: 'q1' },
        ],
      },
    ],
    [
      'am points at a pin that clean dropped (no string id)',
      {
        cards: [
          {
            id: 'a',
            image: { asset: 'x' },
            marks: [
              { id: 5, n: 1 },
              { id: 'p1', n: 2 },
            ],
          },
          { id: 'b' },
        ],
        links: [
          { id: 'l', a: 'a', b: 'b', am: 5 },
          { id: 'm', a: 'a', b: 'b', am: 'p1' },
        ],
      },
    ],
    [
      'am on a card whose image was dropped',
      {
        cards: [{ id: 'a', image: { asset: '' }, marks: [{ id: 'p1' }] }, { id: 'b' }],
        links: [{ id: 'l', a: 'a', b: 'b', am: 'p1' }],
      },
    ],
    [
      'am with duplicate card ids: the last card with that id decides',
      {
        cards: [
          { id: 'a', image: { asset: 'x' }, marks: [{ id: 'p1' }] },
          { id: 'a' },
          { id: 'b' },
        ],
        links: [{ id: 'l', a: 'a', b: 'b', am: 'p1' }],
      },
    ],
    [
      'am with duplicate card ids, pin on the last one',
      {
        cards: [
          { id: 'a' },
          { id: 'a', image: { asset: 'x' }, marks: [{ id: 'p1' }] },
          { id: 'b' },
        ],
        links: [{ id: 'l', a: 'a', b: 'b', am: 'p1' }],
      },
    ],
    [
      'a link between cards with pins that clean renumbered',
      {
        cards: [
          {
            id: 'a',
            image: { asset: 'x' },
            marks: [
              { id: 'p1', n: 1 },
              { id: 'p2', n: 1 },
            ],
          },
          { id: 'b' },
        ],
        links: [{ id: 'l', a: 'a', b: 'b', am: 'p2' }],
      },
    ],
  ];
  it.each(cases)('%s', (_n, input) => {
    run(input);
  });

  it('key order of a link is id, a, b, dir, as, bs, label, am, bm', () => {
    const l = run(link({ bm: 'q1', am: 'p1', label: 'x', bs: 'left', as: 'top', dir: 'both' }))
      .links[0]!;
    expect(keys(l)).toEqual(['id', 'a', 'b', 'dir', 'as', 'bs', 'label', 'am', 'bm']);
    expect(keys(run(link({})).links[0])).toEqual(['id', 'a', 'b', 'dir']);
  });
});

describe('-0 is preserved as v1 has it', () => {
  // Math.round(-0.4) is -0. JSON.stringify writes it as "0", so only an exact
  // check sees the difference.
  it('card and frame coordinates in (-0.5, 0) round to -0, as in v1', () => {
    const input = {
      cards: [{ id: 'a', x: -0.4, y: -0.1 }],
      frames: [{ id: 'f', x: -0.4, y: -0.49 }],
    };
    const got = clean(structuredClone(input)) as Out;
    const want = v1().fn.clean(structuredClone(input)) as Out;
    for (const [g, w] of [
      [got.cards[0]!.x, want.cards[0]!.x],
      [got.cards[0]!.y, want.cards[0]!.y],
      [got.frames[0]!.x, want.frames[0]!.x],
      [got.frames[0]!.y, want.frames[0]!.y],
    ]) {
      expect(Object.is(g, w)).toBe(true);
      expect(Object.is(w, -0)).toBe(true);
    }
    expect(JSON.stringify(got)).toBe(JSON.stringify(want));
    expect(JSON.stringify(got)).toContain('"x":0');
  });

  it('an exact -0 or +0 input becomes +0', () => {
    const got = clean({ cards: [{ id: 'a', x: -0, y: 0 }] }) as Out;
    expect(Object.is(got.cards[0]!.x, 0)).toBe(true);
    expect(Object.is(got.cards[0]!.y, 0)).toBe(true);
  });

  it('image size in (-0.5, 0) becomes +0 (Math.max(0, -0) is +0)', () => {
    const input = { cards: [{ id: 'a', image: { asset: 'x', w: -0.4, h: -0.4 } }] };
    const got = (clean(structuredClone(input)) as Out).cards[0]!.image as { w: number; h: number };
    const want = (v1().fn.clean(structuredClone(input)) as Out).cards[0]!.image as {
      w: number;
      h: number;
    };
    expect(Object.is(got.w, want.w)).toBe(true);
    expect(Object.is(got.h, want.h)).toBe(true);
    expect(Object.is(want.w, 0)).toBe(true);
  });

  it('a tiny positive card h and a -0 pin position match v1 exactly', () => {
    const input = {
      cards: [{ id: 'a', h: 0.3, image: { asset: 'x' }, marks: [{ id: 'p', x: -0, y: -0.2 }] }],
    };
    const got = (clean(structuredClone(input)) as Out).cards[0]!;
    const want = (v1().fn.clean(structuredClone(input)) as Out).cards[0]!;
    expect(shape(got)).toBe(shape(want));
  });
});

describe('never mutates its input', () => {
  it('leaves a deep-frozen board untouched and returns new objects', () => {
    const input = {
      cards: [
        {
          id: 'a',
          x: 1,
          tags: [{ id: 't', label: 'Goal' }],
          image: { asset: 'x' },
          marks: [{ id: 'p', n: 1, w: 0.2, h: 0.2 }],
        },
        { id: 'b', num: 1 },
      ],
      frames: [{ id: 'f', cards: ['a', 'b'] }],
      links: [{ id: 'l', a: 'a', b: 'b', am: 'p', label: ' x ' }],
      seq: 1,
    };
    const frozen = structuredClone(input);
    const freeze = (v: unknown): void => {
      if (v && typeof v === 'object') {
        Object.freeze(v);
        Object.values(v).forEach(freeze);
      }
    };
    freeze(frozen);
    const before = shape(frozen);
    const out = clean(frozen) as Out;
    expect(shape(frozen)).toBe(before);
    expect(out.cards[0]).not.toBe(frozen.cards[0]);
    expect(out.frames[0]).not.toBe(frozen.frames[0]);
    expect(out.links[0]).not.toBe(frozen.links[0]);
    expect(Object.isFrozen(out)).toBe(false);
    expect(() => {
      out.cards[0]!.x = 5;
      out.seq = 9;
    }).not.toThrow();
  });

  it('output shares no mutable object with the input (tags, marks, cards arrays)', () => {
    const input = {
      cards: [
        { id: 'a', tags: [{ id: 't', label: 'x' }], image: { asset: 'x' }, marks: [{ id: 'p' }] },
      ],
      frames: [{ id: 'f', cards: ['a'] }],
    };
    const out = clean(input) as Out;
    const card = out.cards[0]!;
    expect(card.tags).not.toBe(input.cards[0]!.tags);
    expect(card.marks).not.toBe(input.cards[0]!.marks);
    expect(card.image).not.toBe(input.cards[0]!.image);
    expect(out.frames[0]!.cards).not.toBe(input.frames[0]!.cards);
  });

  it('two calls on the same input give separate results', () => {
    const input = { cards: [{ id: 'a' }] };
    const a = clean(input) as Out;
    const b = clean(input) as Out;
    a.cards[0]!.x = 99;
    expect(b.cards[0]!.x).toBe(0);
  });
});

describe('items that are functions with a string id (v1 only tests truthiness)', () => {
  // `c && typeof c.id === 'string'` keeps any truthy value with a string id,
  // not only plain objects.
  const fn = (props: Record<string, unknown>) => Object.assign(() => 0, props);
  const makers: [string, () => unknown][] = [
    ['in cards', () => ({ cards: [fn({ id: 'a' }), { id: 'b' }] })],
    [
      "in a card's tags",
      () => ({
        cards: [{ id: 'a', tags: [fn({ id: 't', label: 'x' }), fn({ id: 'u', label: 'Goal' })] }],
      }),
    ],
    [
      "in a card's marks",
      () => ({
        cards: [{ id: 'a', image: { asset: 'x' }, marks: [fn({ id: 'p', n: 2, x: 0.5 })] }],
      }),
    ],
    ['in frames', () => ({ cards: [{ id: 'a' }], frames: [fn({ id: 'f', cards: ['a'] })] })],
    [
      'in links',
      () => ({
        cards: [{ id: 'a' }, { id: 'b' }],
        links: [fn({ id: 'l', a: 'a', b: 'b', dir: 'both' })],
      }),
    ],
  ];
  it.each(makers)('%s', (_n, make) => {
    const got = compareCleanMade(clean, v1().fn.clean, make) as Out;
    // The function was kept, not dropped.
    expect(
      got.cards.length +
        got.frames.length +
        got.links.length +
        got.cards.flatMap((c) => [...(c.tags as unknown[]), ...((c.marks as unknown[]) ?? [])])
          .length,
    ).toBeGreaterThan(0);
  });
});

describe('throws like v1 where v1 throws', () => {
  const makers: [string, () => unknown][] = [
    ['a BigInt as the whole input', () => 0n],
    ['a BigInt x', () => ({ cards: [{ id: 'a', x: 1n }] })],
    ['a BigInt seq', () => ({ cards: [], seq: 1n })],
    ['a Symbol y', () => ({ cards: [{ id: 'a', y: Symbol('y') }] })],
    ['a BigInt card w', () => ({ cards: [{ id: 'a', w: 1n }] })],
    ['a BigInt frame w', () => ({ cards: [], frames: [{ id: 'f', w: 1n }] })],
    [
      'a BigInt pin n',
      () => ({ cards: [{ id: 'a', image: { asset: 'x' }, marks: [{ id: 'p', n: 1n }] }] }),
    ],
    [
      'a Symbol title (String(Symbol) does not throw, so both return a result)',
      () => ({ cards: [{ id: 'a', title: Symbol('t') }] }),
    ],
    [
      'an object whose valueOf throws',
      () => ({
        cards: [
          {
            id: 'a',
            x: {
              valueOf: () => {
                throw new RangeError('boom');
              },
            },
          },
        ],
      }),
    ],
    [
      'an object with no usable conversion',
      () => ({ cards: [{ id: 'a', x: Object.create(null) }] }),
    ],
  ];
  it.each(makers)('%s', (_n, make) => {
    expectSameOutcome(
      () => clean(make()),
      () => v1().fn.clean(make()),
    );
  });
});

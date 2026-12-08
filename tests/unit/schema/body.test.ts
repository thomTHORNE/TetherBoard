// nameOf, bodyOf, remoteBody: differential tests against v1, plus the
// consistency the sync code relies on (the remote filter compares
// remoteBody(snapshot data) with the body v1 last saved).
import { describe, expect, it } from 'vitest';
import { clean } from '../../../src/schema/clean';
import { bodyOf, nameOf, remoteBody } from '../../../src/schema/body';
import {
  expectSame,
  expectSameOutcome,
  genBoard,
  isSecondPassStable,
  makeRng,
  shape,
  STRS,
  useV1,
} from './helpers';

const v1 = useV1();

const BOARD = {
  cards: [
    { id: 'a', x: 1.4, y: 2, title: 'A', num: 2 },
    { id: 'b', x: 3, y: 4, title: 'B' },
  ],
  links: [{ id: 'l', a: 'a', b: 'b', dir: 'forward' }],
  frames: [{ id: 'f', title: 'F', cards: ['a'] }],
  seq: 1,
};

describe('nameOf', () => {
  const cases: [string, unknown][] = [
    ['undefined document', undefined],
    ['null document', null],
    ['0', 0],
    ['empty string', ''],
    ['a string (has no name)', 'a board'],
    ['an array', []],
    ['an empty object', {}],
    ['name undefined', { name: undefined }],
    ['name null', { name: null }],
    ['name 0', { name: 0 }],
    ['name false', { name: false }],
    ['name NaN', { name: NaN }],
    ['name empty', { name: '' }],
    ['name blank', { name: '   \t\n' }],
    ['name padded', { name: '  Roadmap  ' }],
    ['name a number', { name: 42 }],
    ['name true', { name: true }],
    ['name an object', { name: {} }],
    ['name an array', { name: ['x', 'y'] }],
    ['name with inner newline', { name: 'a\nb' }],
    ['exactly 80 characters', { name: 'n'.repeat(80) }],
    ['81 characters', { name: 'n'.repeat(81) }],
    ['200 characters', { name: 'n'.repeat(200) }],
    ['padding is trimmed before the cut', { name: '   ' + 'n'.repeat(80) + '  ' }],
    ['the cut can leave a trailing space (no second trim)', { name: 'n'.repeat(79) + ' tail' }],
    ['the cut splits a surrogate pair', { name: 'n'.repeat(79) + '😀' }],
    ['unicode', { name: 'Böard ✓ 日本語' }],
    ['a function has a name property', function foo() {}],
  ];

  it.each(cases)('%s', (_n, d) => {
    expectSame(nameOf(d), v1().fn.nameOf(d));
  });

  it('falls back to "Untitled board" and never returns more than 80 characters', () => {
    expect(nameOf({ name: ' ' })).toBe('Untitled board');
    expect(nameOf({ name: 'q'.repeat(500) })).toHaveLength(80);
  });

  it('matches v1 on generated documents (seed 21)', () => {
    const r = makeRng(21);
    for (let i = 0; i < 300; i++) {
      const d = r.chance(0.1) ? r.pick(STRS) : { name: r.pick(STRS) };
      expectSame(nameOf(d), v1().fn.nameOf(d));
    }
  });
});

describe('bodyOf', () => {
  it('serialises name, createdAt, then the cleaned board, in that key order', () => {
    const text = bodyOf('My board', 123, structuredClone(BOARD));
    expect(Object.keys(JSON.parse(text))).toEqual([
      'name',
      'createdAt',
      'cards',
      'seq',
      'frames',
      'links',
    ]);
    expect(text).toBe(v1().fn.bodyOf('My board', 123, structuredClone(BOARD)));
  });

  const createdAts: [string, unknown][] = [
    ['undefined', undefined],
    ['null', null],
    ['a number', 1700000000000],
    ['a fraction', 5.5],
    ['a negative number', -3],
    ['zero', 0],
    ['negative zero', -0],
    ['NaN', NaN],
    ['Infinity', Infinity],
    ['1e21', 1e21],
    ['a numeric string', '5'],
    ['a padded numeric string', ' 5 '],
    ['a hex string', '0x10'],
    ['an empty string', ''],
    ['a word', 'yesterday'],
    ['true', true],
    ['false', false],
    ['an empty array', []],
    ['a one-number array', [7]],
    ['an object', {}],
  ];

  it.each(createdAts)('createdAt %s', (_n, createdAt) => {
    const text = bodyOf('n', createdAt, structuredClone(BOARD));
    expect(text).toBe(v1().fn.bodyOf('n', createdAt, structuredClone(BOARD)));
  });

  const names: [string, unknown][] = [
    ['plain', 'My board'],
    ['empty', ''],
    ['undefined (the key is dropped by JSON)', undefined],
    ['null', null],
    ['a number', 5],
    ['NaN (JSON null)', NaN],
    ['an object', { a: 1 }],
    ['an array', ['a']],
    ['a function (the key is dropped)', () => 1],
    ['quotes, backslash and newline', 'a"b\\c\nd'],
    ['unicode', 'Böard 😀'],
    ['a lone surrogate', '\ud83d'],
    ['not trimmed or cut by bodyOf', '  ' + 'n'.repeat(120) + '  '],
  ];

  it.each(names)('name %s is passed through as given', (_n, name) => {
    const text = bodyOf(name as never, 1, structuredClone(BOARD));
    expect(text).toBe(v1().fn.bodyOf(name, 1, structuredClone(BOARD)));
  });

  const boards: [string, unknown][] = [
    ['undefined', undefined],
    ['null', null],
    ['a string', 'x'],
    ['an empty object', {}],
    ['a normal board', BOARD],
    ['a board with extra keys', { ...BOARD, name: 'ignored', createdAt: 5, extra: true }],
  ];

  it.each(boards)('board %s', (_n, s) => {
    expect(bodyOf('n', 0, structuredClone(s))).toBe(v1().fn.bodyOf('n', 0, structuredClone(s)));
  });

  it('the name and createdAt arguments win over fields of the board', () => {
    const text = bodyOf('given', 9, { ...BOARD, name: 'ignored', createdAt: 5 });
    expect(JSON.parse(text)).toMatchObject({ name: 'given', createdAt: 9 });
  });

  it('is exactly JSON.stringify({ name, createdAt: +createdAt || 0, ...clean(s) })', () => {
    const r = makeRng(31);
    for (let i = 0; i < 100; i++) {
      const s = genBoard(r);
      const createdAt: unknown = r.pick([undefined, '5', 7, -3, NaN, '', 2.5]);
      const text = bodyOf('n', createdAt, structuredClone(s));
      expect(text).toBe(
        JSON.stringify({
          name: 'n',
          createdAt: +(createdAt as number) || 0,
          ...clean(structuredClone(s)),
        }),
      );
    }
  });

  it('does not change the board it is given, frozen or not', () => {
    const board = Object.freeze(structuredClone(BOARD));
    const before = shape(board);
    bodyOf('n', 1, board);
    expect(shape(board)).toBe(before);
  });

  it.each([
    ['a BigInt name', 1n, 1, BOARD],
    ['a BigInt createdAt', 'n', 1n, BOARD],
    ['a BigInt inside a card field', 'n', 1, { cards: [{ id: 'a', x: 1n }] }],
  ])('throws like v1: %s', (_n, name, createdAt, s) => {
    expectSameOutcome(
      () => bodyOf(name as never, createdAt, structuredClone(s)),
      () => v1().fn.bodyOf(name, createdAt, structuredClone(s)),
    );
  });

  it('matches v1 on generated boards, names and createdAt values (seed 32)', () => {
    const r = makeRng(32);
    const createdAts: unknown[] = [
      undefined,
      null,
      0,
      -0,
      1,
      1700000000000,
      '5',
      ' 9 ',
      'x',
      NaN,
      -2.5,
      true,
      [],
      [3],
    ];
    for (let i = 0; i < 300; i++) {
      const s = genBoard(r);
      const name = r.pick(STRS);
      const createdAt = r.pick(createdAts);
      expect(bodyOf(name as never, createdAt, structuredClone(s))).toBe(
        v1().fn.bodyOf(name, createdAt, structuredClone(s)),
      );
    }
  });
});

describe('remoteBody', () => {
  const docs: [string, unknown][] = [
    ['undefined', undefined],
    ['null', null],
    ['a string', 'x'],
    ['a number', 7],
    ['an empty object', {}],
    ['a stored board', { name: 'My board', createdAt: 1700000000000, ...BOARD }],
    ['a padded name', { name: '  Padded  ', createdAt: 5, ...BOARD }],
    ['a name over 80 characters', { name: 'n'.repeat(95), createdAt: 5, ...BOARD }],
    ['a blank name', { name: '   ', createdAt: 5, ...BOARD }],
    ['createdAt a string', { name: 'a', createdAt: '5', ...BOARD }],
    ['createdAt missing', { name: 'a', ...BOARD }],
    ['createdAt NaN', { name: 'a', createdAt: NaN, ...BOARD }],
    ['name not a string', { name: { x: 1 }, createdAt: 1, ...BOARD }],
    ['messy cards', { name: 'a', createdAt: 1, cards: [null, { id: 'a', x: '3' }, { id: 5 }] }],
  ];

  it.each(docs)('%s', (_n, d) => {
    expect(remoteBody(structuredClone(d))).toBe(v1().fn.remoteBody(structuredClone(d)));
  });

  it('is bodyOf(nameOf(d), d.createdAt, d)', () => {
    const d = { name: '  X  ', createdAt: '8', ...BOARD };
    expect(remoteBody(d)).toBe(bodyOf(nameOf(d), d.createdAt, d));
    expect(JSON.parse(remoteBody(d))).toMatchObject({ name: 'X', createdAt: 8 });
  });

  it('works on frozen db data and does not change it', () => {
    const d = Object.freeze(structuredClone({ name: 'a', createdAt: 1, ...BOARD }));
    const before = shape(d);
    expect(remoteBody(d)).toBe(v1().fn.remoteBody(structuredClone(d)));
    expect(shape(d)).toBe(before);
  });

  it('matches v1 on generated documents (seed 41)', () => {
    const r = makeRng(41);
    for (let i = 0; i < 300; i++) {
      const board = genBoard(r);
      const d =
        board && typeof board === 'object' && !Array.isArray(board) && r.chance(0.9)
          ? { name: r.pick(STRS), createdAt: r.pick([1, '7', undefined, NaN, -1.5, 'x']), ...board }
          : board;
      expect(remoteBody(structuredClone(d))).toBe(v1().fn.remoteBody(structuredClone(d)));
    }
  });
});

describe('bodyOf and remoteBody agree', () => {
  // The remote filter (v1-map T7) drops a snapshot when
  // remoteBody(data) === lastSavedJson, and lastSavedJson comes from
  // bodyOf(meta.name, meta.createdAt, state). So a saved body, read back as
  // data, must give the same text.
  const implementations = [
    ['new', () => ({ bodyOf, remoteBody, clean: clean as (s: unknown) => unknown })],
    [
      'v1',
      () => ({
        bodyOf: v1().fn.bodyOf as (n: unknown, c: unknown, s: unknown) => string,
        remoteBody: v1().fn.remoteBody as (d: unknown) => string,
        clean: v1().fn.clean as (s: unknown) => unknown,
      }),
    ],
  ] as const;

  it.each(implementations)('%s: remoteBody(JSON.parse(bodyOf(...))) === bodyOf(...)', (_n, get) => {
    const impl = get();
    const r = makeRng(51);
    let checked = 0;
    for (let i = 0; i < 300; i++) {
      const raw = genBoard(r);
      const once = impl.clean(structuredClone(raw));
      // Some v1 quirks make a second clean() change values (see helpers).
      if (!isSecondPassStable(raw, once)) continue;
      // The live state is always an already-cleaned board; clean twice so key
      // order is settled (see clean.test.ts, "num key order").
      const state = impl.clean(once);
      const name = nameOf({ name: r.pick(STRS) });
      const createdAt = r.pick([0, 1, 1700000000000, 42]);
      const saved = impl.bodyOf(name, createdAt, state);
      expect(impl.remoteBody(JSON.parse(saved))).toBe(saved);
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('a name that nameOf would change is not stable: remoteBody normalises it', () => {
    // The sync code only compares bodies built from meta.name, which is
    // always already normalised. This pins that bodyOf itself does not
    // normalise the name.
    const saved = bodyOf('  raw  ', 1, structuredClone(BOARD));
    expect(JSON.parse(saved).name).toBe('  raw  ');
    expect(remoteBody(JSON.parse(saved))).not.toBe(saved);
    expect(JSON.parse(remoteBody(JSON.parse(saved))).name).toBe('raw');
  });
});

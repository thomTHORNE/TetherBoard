// typeOf, cardType, tagKey: differential tests against v1.
import { describe, expect, it } from 'vitest';
import { TYPES } from '../../../src/schema/constants';
import { cardType, tagKey, typeOf } from '../../../src/schema/tags';
import { expectSame, expectSameOutcome, makeRng, shape, STRS, useV1 } from './helpers';

const v1 = useV1();

describe('typeOf', () => {
  const labels: [string, unknown][] = [
    ['canonical names', 'Goal'],
    ['lower case', 'goal'],
    ['upper case', 'GOAL'],
    ['mixed case', 'oPeN qUeStIoN'],
    ['padded with spaces', '  Risk  '],
    ['padded with tab and newline', '\tDecision\n'],
    ['non-breaking spaces (trim removes them)', ' Goal '],
    ['double space inside', 'Open  question'],
    ['no space inside', 'Openquestion'],
    ['prefix of a type', 'Goa'],
    ['type plus suffix', 'Goals'],
    ['empty string', ''],
    ['blank string', '   '],
    ['unknown label', 'Urgent'],
    ['inherited property name', 'constructor'],
    ['undefined', undefined],
    ['null', null],
    ['0', 0],
    ['false', false],
    ['NaN', NaN],
    ['true', true],
    ['a number', 5],
    ['an empty array', []],
    ['an array that stringifies to a type', ['goal']],
    ['two-element array', ['goal', 'risk']],
    ['an empty object', {}],
    ['an object whose toString gives a type', { toString: () => '  BRANCH ' }],
  ];

  it.each(labels)('%s', (_name, label) => {
    expectSame(typeOf(label), v1().fn.typeOf(label));
  });

  it('every type name matches in every case and padding, with the canonical name and colour', () => {
    for (const [name, color] of TYPES) {
      for (const label of [name, name.toLowerCase(), name.toUpperCase(), ` ${name}\n`]) {
        expectSame(typeOf(label), v1().fn.typeOf(label));
        expect(JSON.stringify(typeOf(label))).toBe(JSON.stringify({ name, color }));
      }
    }
  });

  it('returns null (not undefined) for no match, and a fresh object each time', () => {
    expect(typeOf('nope')).toBeNull();
    const first = typeOf('goal');
    const second = typeOf('goal');
    expect(first).not.toBe(second);
    (first as { name: string }).name = 'changed';
    expect(typeOf('goal')?.name).toBe('Goal');
    expect(TYPES[0]?.[0]).toBe('Goal');
  });

  it('matches v1 on generated labels (seed 11)', () => {
    const r = makeRng(11);
    const pool: unknown[] = [
      ...STRS,
      ...TYPES.flatMap(([n]: readonly [string, string]) => [
        n,
        n.toLowerCase(),
        ` ${n} `,
        n.toUpperCase(),
        n + 'x',
        'x' + n,
      ]),
      0,
      NaN,
      -0,
    ];
    for (let i = 0; i < 400; i++) {
      const label = r.pick(pool);
      expectSame(typeOf(label), v1().fn.typeOf(label));
    }
  });
});

describe('cardType', () => {
  const tag = (id: string, prop: unknown, label = 'x') => ({ id, prop, label, color: '#7d7a75' });
  const cases: [string, () => unknown][] = [
    ['no tags', () => ({ tags: [] })],
    ['one type tag', () => ({ tags: [tag('t1', 'type', 'Goal')] })],
    ['custom tags only', () => ({ tags: [tag('t1', 'custom'), tag('t2', 'custom')] })],
    ['type tag after custom tags', () => ({ tags: [tag('t1', 'custom'), tag('t2', 'type')] })],
    [
      'two type tags: the first wins',
      () => ({ tags: [tag('t1', 'type', 'A'), tag('t2', 'type', 'B')] }),
    ],
    [
      'prop is compared strictly',
      () => ({ tags: [tag('t1', 'Type'), tag('t2', ' type'), tag('t3', undefined)] }),
    ],
    ['extra card fields are ignored', () => ({ id: 'c', title: 'T', tags: [tag('t1', 'type')] })],
  ];

  it.each(cases)('%s', (_name, make) => {
    const got = cardType(make() as never);
    const want = v1().fn.cardType(make());
    expect(shape(got)).toBe(shape(want));
  });

  it('returns the tag object itself, not a copy', () => {
    const card = { tags: [tag('t1', 'custom'), tag('t2', 'type', 'Goal')] };
    expect(cardType(card as never)).toBe(card.tags[1]);
  });

  it('returns undefined when there is no type tag', () => {
    expect(cardType({ tags: [] } as never)).toBeUndefined();
  });

  it.each([
    ['tags missing', {}],
    ['tags null', { tags: null }],
    ['tags a string', { tags: 'type' }],
    ['tags an object', { tags: {} }],
    ['a null tag before the match', { tags: [null, tag('t', 'type')] }],
    ['an undefined tag', { tags: [undefined] }],
    ['a null tag after the match is never reached', { tags: [tag('t', 'type'), null] }],
    ['the card is null', null],
    ['the card is undefined', undefined],
  ])('same outcome as v1 for bad input: %s', (_name, card) => {
    expectSameOutcome(
      () => cardType(structuredClone(card) as never),
      () => v1().fn.cardType(structuredClone(card)),
    );
  });
});

describe('tagKey', () => {
  const cases: [string, unknown][] = [
    ['type tag', { prop: 'type', label: 'Goal' }],
    ['custom tag', { prop: 'custom', label: 'urgent' }],
    ['upper case is lowered', { prop: 'custom', label: 'URGENT' }],
    ['padding is trimmed', { prop: 'custom', label: '  Urgent \n' }],
    ['inner spaces are kept', { prop: 'custom', label: 'a  b' }],
    ['empty label', { prop: 'custom', label: '' }],
    ['blank label', { prop: 'custom', label: '   ' }],
    ['prop is not normalised', { prop: 'Type', label: 'goal' }],
    ['prop undefined', { label: 'x' }],
    ['prop null', { prop: null, label: 'x' }],
    ['prop a number', { prop: 5, label: 'x' }],
    ['non-ASCII lowering', { prop: 'custom', label: 'ÀÉÎ ǅ ẞ' }],
    ['dotted capital I', { prop: 'custom', label: 'İ' }],
    ['extra fields are ignored', { id: 't', prop: 'type', label: 'Risk', color: '#fff' }],
  ];

  it.each(cases)('%s', (_name, t) => {
    expect(tagKey(structuredClone(t) as never)).toBe(v1().fn.tagKey(structuredClone(t)));
  });

  it('is prop + ":" + trimmed lower-case label', () => {
    expect(tagKey({ prop: 'type', label: ' Open Question ' })).toBe('type:open question');
  });

  it.each([
    ['label missing', { prop: 'custom' }],
    ['label undefined', { prop: 'custom', label: undefined }],
    ['label null', { prop: 'custom', label: null }],
    ['label a number', { prop: 'custom', label: 5 }],
    ['label an array', { prop: 'custom', label: ['x'] }],
    ['label an object', { prop: 'custom', label: {} }],
    ['tag null', null],
    ['tag undefined', undefined],
  ])('throws like v1 when it cannot read a string label: %s', (_name, t) => {
    expectSameOutcome(
      () => tagKey(structuredClone(t) as never),
      () => v1().fn.tagKey(structuredClone(t)),
    );
    expect(() => tagKey(structuredClone(t) as never)).toThrow();
  });

  it('matches v1 on generated tags (seed 12)', () => {
    const r = makeRng(12);
    const props: unknown[] = ['type', 'custom', 'Type', undefined, null, 5, ''];
    const labels: unknown[] = [...STRS, 'Goal', ' goal ', 'ÀB', 'İ'];
    for (let i = 0; i < 300; i++) {
      const t = { prop: r.pick(props), label: r.pick(labels) };
      expectSameOutcome(
        () => tagKey(structuredClone(t) as never),
        () => v1().fn.tagKey(structuredClone(t)),
      );
    }
  });
});

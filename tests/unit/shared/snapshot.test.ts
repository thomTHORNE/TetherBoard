// Self-tests of the snapshot text: it must lose nothing the old differential
// comparisons looked at, and it must never write two different values alike.
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { SnapLog, show, useSnapshot, WIDTH } from './snapshot';

const snap = useSnapshot();
const snapLog = (): SnapLog => new SnapLog();

const withHole = (): unknown[] => {
  const a: unknown[] = [1, 2, 3];
  delete a[1];
  return a;
};

describe('show', () => {
  it('writes plain data as readable one-line JSON-like text', () => {
    expect(show({ a: [1, 'b', null, true], c: { d: 1.5 } })).toBe(
      '{"a": [1, "b", null, true], "c": {"d": 1.5}}',
    );
    expect(show([])).toBe('[]');
    expect(show({})).toBe('{}');
  });

  it.each([
    ['-0', -0, '-0'],
    ['NaN', NaN, 'NaN'],
    ['Infinity', Infinity, 'Infinity'],
    ['-Infinity', -Infinity, '-Infinity'],
    ['undefined', undefined, 'undefined'],
    ['a bigint', 12345678901234567890n, '12345678901234567890n'],
    ['a string that looks like a number', '5', '"5"'],
    ['an array hole', withHole(), '[1, <hole>, 3]'],
    ['undefined in an array', [1, undefined, 3], '[1, undefined, 3]'],
    ['an undefined-valued key', { a: undefined, b: 1 }, '{"a": undefined, "b": 1}'],
    ['key order', { b: 1, a: 2 }, '{"b": 1, "a": 2}'],
    ['a Set in insertion order', new Set([3, 1, 'x']), 'Set {3, 1, "x"}'],
    [
      'a Map',
      new Map<unknown, unknown>([
        ['k', { a: -0 }],
        [NaN, [1]],
      ]),
      'Map {"k" => {"a": -0}, NaN => [1]}',
    ],
    ['a lone surrogate', '\ud83d', '"\\ud83d"'],
    ['a key named $', { $: 'undefined' }, '{"$": "undefined"}'],
    ['a function', () => 1, '[Function]'],
  ])('keeps %s', (_name, value, text) => {
    expect(show(value)).toBe(text);
  });

  it('writes a long run of one character once, with its length, and shorter runs in full', () => {
    expect(show('x'.repeat(80))).toBe('"x" * 80');
    expect(show('😀'.repeat(30))).toBe('"😀" * 30');
    expect(show('x'.repeat(24))).toBe('"x" * 24');
    expect(show('x'.repeat(23))).toBe(`"${'x'.repeat(23)}"`);
    expect(show(' '.repeat(40))).toBe('" " * 40');
    expect(show('x'.repeat(30) + 'y')).toBe(`"${'x'.repeat(30)}y"`);
    expect(show('x'.repeat(24))).not.toBe(show('x'.repeat(25)));
    expect(show('x'.repeat(24))).not.toBe(show('y'.repeat(24)));
    // A string that spells the notation is still a quoted string.
    expect(show('"x" * 80')).toBe('"\\"x\\" * 80"');
  });

  it('keeps a key named __proto__ as a key', () => {
    expect(show(JSON.parse('{"__proto__": {"a": 1}, "b": 2}'))).toBe(
      '{"__proto__": {"a": 1}, "b": 2}',
    );
  });

  it('writes values that differ in one detail differently', () => {
    const pairs: [unknown, unknown][] = [
      [0, -0],
      [NaN, null],
      [undefined, null],
      [1, '1'],
      [
        { a: 1, b: 2 },
        { b: 2, a: 1 },
      ],
      [{ a: undefined }, {}],
      [[1, undefined, 3], withHole()],
      [[], {}],
      [new Set([1]), [1]],
      [new Map(), new Set()],
      [new Map([[1, 2]]), { 1: 2 }],
      [new Map([[1, [2]]]), new Map([[[1], 2]])],
      [
        [[1, 2], 3],
        [1, [2, 3]],
      ],
      ['a, b', ['a', 'b']],
      [true, 'true'],
    ];
    for (const [a, b] of pairs) expect(show(a)).not.toBe(show(b));
  });

  it('reads values of another realm like local ones', () => {
    const foreign = vm.runInNewContext(
      '({ a: [1, -0], m: new Map([[1, { x: NaN }]]), s: new Set([1]) })',
    ) as unknown;
    expect(Object.getPrototypeOf(foreign)).not.toBe(Object.prototype);
    expect(show(foreign)).toBe(
      show({ a: [1, -0], m: new Map([[1, { x: NaN }]]), s: new Set([1]) }),
    );
  });

  it('breaks a value that is too wide for one line, one member per line', () => {
    const wide = { list: Array.from({ length: 100 }, (_v, i) => i * 1000), name: 'x' };
    const text = show(wide);
    expect(text.split('\n').length).toBeGreaterThan(3);
    expect(text.startsWith('{\n  "list": [\n')).toBe(true);
    for (const line of text.split('\n')) expect(line.length).toBeLessThanOrEqual(WIDTH);
  });

  it('throws on a circular value and on values it cannot write exactly', () => {
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(() => show(loop)).toThrow('circular');
    expect(() => show(new Date(0))).toThrow('unsupported');
    expect(() => show(new (class A {})())).toThrow('unsupported');
  });

  it('writes the same object twice (a shared reference is not a loop)', () => {
    const shared = { a: 1 };
    expect(show([shared, shared])).toBe('[{"a": 1}, {"a": 1}]');
  });
});

describe('snapLog', () => {
  it('a single unlabelled value is written as itself', () => {
    expect(snapLog().add({ a: 1 }).text()).toBe('{"a": 1}');
  });

  it('several values are headed by their index, or by their label', () => {
    expect(snapLog().add(1).add('x').text()).toBe('0: 1\n1: "x"');
    expect(snapLog().add(1, 'case 7').add(2, 'case 8').text()).toBe('case 7: 1\ncase 8: 2');
  });

  it('a value that needs several lines is indented under its heading', () => {
    const wide = { list: Array.from({ length: 100 }, (_v, i) => i * 1000) };
    const text = snapLog().add(wide, 'w').add(1, 'n').text();
    expect(text.startsWith('w:\n  {\n    "list": [\n')).toBe(true);
    expect(text.endsWith('\nn: 1')).toBe(true);
  });

  it('addJson keeps a JSON text as it is, and refuses a text with a lone surrogate', () => {
    expect(snapLog().addJson('{"b":1,"a":[2]}').text()).toBe('{"b":1,"a":[2]}');
    expect(() => snapLog().addJson('\ud83d')).toThrow('well-formed');
  });

  it('addJson writes a long run of one character once, and refuses a text that spells the marker', () => {
    const text = `{"t":"${'x'.repeat(80)}","u":"${'y'.repeat(23)}"}`;
    expect(snapLog().addJson(text).text()).toBe(`{"t":"x⟦×80⟧","u":"${'y'.repeat(23)}"}`);
    expect(() => snapLog().addJson('{"t":"⟦×3⟧"}')).toThrow('marker');
  });
});

describe('useSnapshot', () => {
  it('matches what the test recorded against the snapshot of that test', () => {
    snap.add({ a: -0, b: NaN, c: [1, undefined] });
    snap.add('x', 'a label');
    snap.addJson('{"b":1,"a":[2]}', 'json');
  });

  it('a test that records nothing has no snapshot', () => {
    expect(1).toBe(1);
  });
});

// classifyWriteError and retryDelay: snapshots of their answers. v1's
// handleWriteError (v1 line 818) decides by `err && err.code`: read-only for
// invalid_argument, revoked and not_granted, "too large" for quota_exceeded,
// otherwise a retry whose delay is `1500 + Math.random() * 1500`.
import { describe, expect, it } from 'vitest';
import { outcome, useSnapshot } from '../shared/snapshot';
import { makeRng } from './helpers';
import { classifyWriteError, retryDelay } from './subject';
import type { WriteErrorAction } from './subject';

const snap = useSnapshot();

/** The module's action for `err`, recorded. */
function classify(err: unknown, label?: string): WriteErrorAction {
  const action = classifyWriteError(err);
  snap.add(action, label);
  return action;
}

/** The module's delay for the random number `r`, recorded. */
function delay(r: number, label?: string): number {
  const d = retryDelay(r);
  snap.add(d, label);
  return d;
}

const CODES = [
  'invalid_argument',
  'revoked',
  'not_granted',
  'quota_exceeded',
  'unavailable',
  'resource_exhausted',
  'queue_overflow',
  'permission_denied',
  'failed_precondition',
  'REVOKED',
  'Revoked',
  ' revoked',
  'revoked ',
  'invalid-argument',
  'quota_exceeded2',
  '',
];

describe('classifyWriteError', () => {
  it.each([
    ['invalid_argument', 'read-only'],
    ['revoked', 'read-only'],
    ['not_granted', 'read-only'],
    ['quota_exceeded', 'too-large'],
    ['unavailable', 'retry'],
    ['resource_exhausted', 'retry'],
    ['queue_overflow', 'retry'],
    ['permission_denied', 'retry'],
    ['REVOKED', 'retry'],
    ['', 'retry'],
  ] as const)('code %j is %s', (code, action) => {
    expect(classify({ code })).toBe(action);
  });

  // The err argument itself: v1 reads `err && err.code`.
  const frozen = Object.freeze({ code: 'revoked', message: 'gone' });
  const withProto = Object.create({ code: 'not_granted' }) as unknown;
  const errorWithCode = Object.assign(new Error('x'), { code: 'invalid_argument' });
  const fnWithCode = Object.assign(() => 1, { code: 'quota_exceeded' });
  const SHAPES: [string, unknown, WriteErrorAction][] = [
    ['null', null, 'retry'],
    ['undefined', undefined, 'retry'],
    ['0', 0, 'retry'],
    ['empty string', '', 'retry'],
    ['the string "revoked"', 'revoked', 'retry'],
    ['a number', 42, 'retry'],
    ['true', true, 'retry'],
    ['an empty object', {}, 'retry'],
    ['an Error without a code', new Error('boom'), 'retry'],
    ['an Error with a code', errorWithCode, 'read-only'],
    ['a frozen platform error', frozen, 'read-only'],
    ['an inherited code', withProto, 'read-only'],
    ['a function with a code', fnWithCode, 'too-large'],
    ['code null', { code: null }, 'retry'],
    ['code 0', { code: 0 }, 'retry'],
    ['code as an array', { code: ['revoked'] }, 'retry'],
    ['code as a String object', { code: new String('revoked') }, 'retry'],
    ['code nested one level down', { error: { code: 'revoked' } }, 'retry'],
    ['a message naming the code', { message: 'revoked' }, 'retry'],
    ['an array', ['revoked'], 'retry'],
  ];
  it.each(SHAPES)('err %s', (_name, err, action) => {
    expect(classify(err)).toBe(action);
  });

  it('an err whose code getter throws: the error comes out', () => {
    const boom = {
      get code(): string {
        throw new RangeError('nope');
      },
    };
    const ours = outcome(() => classifyWriteError(boom));
    snap.add(ours);
    expect(ours).toEqual({ threw: 'RangeError' });
  });

  it('300 generated errors', () => {
    const rng = makeRng(0x5eed01);
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const code = rng.chance(0.15)
        ? rng.pick([null, undefined, 0, 1, true, {}, []])
        : rng.pick(CODES);
      const form = rng.int(6);
      const err =
        form === 0
          ? { code }
          : form === 1
            ? Object.assign(new Error('e'), { code })
            : form === 2
              ? Object.freeze({ code, message: 'm' })
              : form === 3
                ? Object.create({ code })
                : form === 4
                  ? { message: 'm', code, extra: i }
                  : rng.pick([null, undefined, 'x', 5, code]);
      seen.add(classify(err, `case ${i}`));
    }
    expect([...seen].sort()).toEqual(['read-only', 'retry', 'too-large']);
  });
});

describe('retryDelay', () => {
  const FIXED = [0, 0.25, 0.5, 0.75, 0.999999, 1e-9, 0.1, 0.2, 0.3, 1 / 3, 2 / 3];

  it.each(FIXED)('Math.random() = %s', (r) => {
    delay(r);
  });

  it('is 1500 ms at 0 and approaches 3000 ms', () => {
    expect(retryDelay(0)).toBe(1500);
    expect(retryDelay(0.5)).toBe(2250);
    expect(retryDelay(0.999999)).toBeLessThan(3000);
  });

  it('values outside [0, 1) are not clamped (v1 does not clamp either)', () => {
    for (const r of [1, 2, -1, -0.5, NaN, Infinity]) delay(r, String(r));
  });

  it('200 retries with Math.random seeded', () => {
    const rng = makeRng(0x5eed02);
    for (let i = 0; i < 200; i++) delay(rng.next(), `retry ${i}`);
  });
});

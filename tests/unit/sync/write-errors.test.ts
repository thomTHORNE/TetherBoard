// classifyWriteError and retryDelay against v1's handleWriteError (v1 line
// 818): which branch it takes is read from #status, readOnly and the retry
// timer; the retry delay from the timer v1 schedules.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadV1Oracle, type V1Oracle } from '../../support/v1-oracle';
import { comparable, makeRng, outcome } from './helpers';
import { setV1Random } from './rig';
import { classifyWriteError, retryDelay } from './subject';
import type { WriteErrorAction } from './subject';

let v1: V1Oracle;
beforeAll(async () => {
  v1 = await loadV1Oracle();
});
afterAll(async () => {
  await v1.close();
});

type Run = {
  action: WriteErrorAction | 'unclassified';
  readOnly: boolean;
  status: { kind: string; text: string };
  /** The delays v1 gave the retry callback's timer. */
  delays: number[];
  retryFired: () => number;
};

/** Calls v1's handleWriteError and reads what it did. */
function runV1(err: unknown, random?: () => number): Run {
  v1.fn.setReadOnly(false);
  v1.fn.setStatus('saved', 'Saved');
  if (random) setV1Random(v1, random);
  const delays: number[] = [];
  let fired = 0;
  const retry = (): void => {
    fired += 1;
  };
  const win = v1.window as unknown as { setTimeout: (...a: unknown[]) => unknown };
  const original = win.setTimeout;
  win.setTimeout = (fn: unknown, ms: unknown, ...rest: unknown[]) => {
    if (fn === retry) delays.push(ms as number);
    return original(fn, ms, ...rest);
  };
  try {
    v1.fn.handleWriteError(err, retry);
  } finally {
    win.setTimeout = original;
  }
  const el = v1.window.document.querySelector('#status') as unknown as HTMLElement;
  const status = { kind: el.dataset.kind ?? '', text: el.textContent ?? '' };
  const readOnly = v1.get('readOnly') as boolean;
  let action: Run['action'] = 'unclassified';
  if (readOnly) action = 'read-only';
  else if (status.text === 'Board is too large to save') action = 'too-large';
  else if (status.text === 'Not saved, retrying' && delays.length === 1) action = 'retry';
  return { action, readOnly, status, delays, retryFired: () => fired };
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

describe('classifyWriteError against v1 handleWriteError', () => {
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
    const run = runV1({ code });
    expect(run.action).toBe(action);
    expect(classifyWriteError({ code })).toBe(action);
  });

  it('read-only: view-only status, no retry timer', () => {
    const run = runV1({ code: 'revoked' });
    expect(run.readOnly).toBe(true);
    expect(run.status).toEqual({ kind: 'warn', text: 'View only' });
    expect(run.delays).toEqual([]);
  });

  it('too-large: error status, no retry timer, still editable', () => {
    const run = runV1({ code: 'quota_exceeded' });
    expect(run.readOnly).toBe(false);
    expect(run.status).toEqual({ kind: 'error', text: 'Board is too large to save' });
    expect(run.delays).toEqual([]);
  });

  it('retry: error status and one retry timer', () => {
    const run = runV1({ code: 'unavailable' });
    expect(run.readOnly).toBe(false);
    expect(run.status).toEqual({ kind: 'error', text: 'Not saved, retrying' });
    expect(run.delays).toHaveLength(1);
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
    const run = runV1(err);
    expect(run.action).toBe(action);
    expect(classifyWriteError(err)).toBe(action);
  });

  it('an err whose code getter throws: both throw the same error', () => {
    const boom = {
      get code(): string {
        throw new RangeError('nope');
      },
    };
    const theirs = outcome(() => v1.fn.handleWriteError(boom, () => {}));
    const ours = outcome(() => classifyWriteError(boom));
    expect(comparable(ours)).toBe(comparable(theirs));
    expect(theirs).toEqual({ threw: 'RangeError' });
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
      const run = runV1(err);
      expect(run.action, `case ${i}`).not.toBe('unclassified');
      expect(classifyWriteError(err), `case ${i}`).toBe(run.action);
      seen.add(run.action);
    }
    expect([...seen].sort()).toEqual(['read-only', 'retry', 'too-large']);
  });
});

describe('retryDelay against the delay v1 gives its retry timer', () => {
  const FIXED = [0, 0.25, 0.5, 0.75, 0.999999, 1e-9, 0.1, 0.2, 0.3, 1 / 3, 2 / 3];

  it.each(FIXED)('Math.random() = %s', (r) => {
    const run = runV1({ code: 'unavailable' }, () => r);
    expect(run.delays).toHaveLength(1);
    expect(Object.is(retryDelay(r), run.delays[0])).toBe(true);
  });

  it('is 1500 ms at 0 and approaches 3000 ms', () => {
    expect(retryDelay(0)).toBe(1500);
    expect(retryDelay(0.5)).toBe(2250);
    expect(retryDelay(0.999999)).toBeLessThan(3000);
  });

  it('values outside [0, 1) are not clamped (v1 does not clamp either)', () => {
    for (const r of [1, 2, -1, -0.5, NaN, Infinity]) {
      const run = runV1({ code: 'unavailable' }, () => r);
      expect(run.delays).toHaveLength(1);
      expect(Object.is(retryDelay(r), run.delays[0]), `random ${r}`).toBe(true);
    }
  });

  it('200 retries with the sandbox Math.random seeded', () => {
    const rng = makeRng(0x5eed02);
    const used: number[] = [];
    const random = (): number => {
      const r = rng.next();
      used.push(r);
      return r;
    };
    for (let i = 0; i < 200; i++) {
      used.length = 0;
      const run = runV1({ code: i % 3 ? 'unavailable' : 'weird' }, random);
      expect(used).toHaveLength(1);
      expect(Object.is(retryDelay(used[0] as number), run.delays[0]), `retry ${i}`).toBe(true);
    }
  });

  it('v1 draws exactly one random number, and only for a retry', () => {
    for (const code of ['revoked', 'invalid_argument', 'not_granted', 'quota_exceeded']) {
      let draws = 0;
      runV1({ code }, () => {
        draws += 1;
        return 0.5;
      });
      expect(draws, code).toBe(0);
    }
  });

  it('the retry callback fires at that delay, and not before', async () => {
    const r = 0.37;
    const run = runV1({ code: 'unavailable' }, () => r);
    const ms = retryDelay(r);
    await v1.advance(Math.floor(ms) - 1);
    expect(run.retryFired()).toBe(0);
    await v1.advance(2);
    expect(run.retryFired()).toBe(1);
  });
});

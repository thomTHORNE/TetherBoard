// The comparison helpers themselves.
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { outcome, useV1 } from './helpers';

const v1 = useV1();

const throwing = (e: unknown) => () => {
  throw e;
};

describe('outcome', () => {
  it('records a TypeError from another realm like a local one', () => {
    const foreign = (): unknown => vm.runInNewContext('null.x');
    const local = (): unknown => (null as unknown as { x: unknown }).x;
    let thrown: unknown;
    try {
      foreign();
    } catch (e) {
      thrown = e;
    }
    // The premise: the foreign error is not an Error of this realm.
    expect(thrown instanceof Error).toBe(false);
    expect(outcome(foreign)).toEqual({ threw: 'TypeError' });
    expect(outcome(foreign)).toEqual(outcome(local));
  });

  it('records errors thrown inside the v1 oracle by name', () => {
    expect(outcome(() => v1().fn.tagKey(null))).toEqual({ threw: 'TypeError' });
    expect(outcome(() => v1().fn.tagKey(null))).toEqual(outcome(throwing(new TypeError('x'))));
  });

  it('still tells errors apart by name, and a non-Error throw from an Error', () => {
    expect(outcome(throwing(new RangeError('x')))).not.toEqual(
      outcome(throwing(new TypeError('x'))),
    );
    expect(outcome(throwing('TypeError'))).toEqual({ threw: 'string' });
    expect(outcome(throwing('TypeError'))).not.toEqual(outcome(throwing(new TypeError('x'))));
    expect(outcome(throwing(null))).toEqual({ threw: 'object' });
    expect(outcome(throwing(undefined))).toEqual({ threw: 'undefined' });
  });

  it('a return value and a throw never match', () => {
    expect(outcome(() => 1)).not.toEqual(outcome(throwing(new Error('x'))));
  });
});

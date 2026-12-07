// A manual clock for the v1 sandbox. happy-dom binds Node's real timers when
// it loads, so Vitest's fake timers can't reach code running in a happy-dom
// window; this replaces the window's own timer functions, requestAnimationFrame,
// performance.now() and Date instead. Time moves only when a test calls
// advance(), and timers run in due order with microtasks drained after each,
// as a browser's event loop would.

import { setImmediate as nodeSetImmediate } from 'node:timers';
import vm from 'node:vm';

type Timer = {
  id: number;
  at: number;
  fn: () => void;
  interval: number | null;
};

export type ManualClock = {
  /** Milliseconds since the sandbox started. */
  now(): number;
  /** Runs every timer due within `ms`, in order, then sets the time to
   * now + ms. Microtasks (promise callbacks) run after each timer. */
  advance(ms: number): Promise<void>;
  /** How many timers are scheduled. */
  pending(): number;
};

/** One frame at 60 Hz, as requestAnimationFrame sees it. */
const FRAME_MS = 16;

/** Lets every queued microtask (in any realm: VM contexts share Node's
 * microtask queue) run. */
const drainMicrotasks = (): Promise<void> =>
  new Promise((resolve) => {
    nodeSetImmediate(resolve);
  });

/**
 * Installs the clock in `window` (a VM context) before any of its scripts run.
 * `epoch` is what Date.now() returns at time 0. `onError` receives exceptions
 * thrown by timer callbacks.
 */
export function installManualClock(
  window: object,
  epoch: number,
  onError: (error: unknown) => void,
): ManualClock {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, Timer>();
  const schedule = (fn: () => void, ms: unknown, interval: boolean): number => {
    const delay = Math.max(0, Number(ms) || 0);
    const id = nextId++;
    timers.set(id, { id, at: now + delay, fn, interval: interval ? Math.max(1, delay) : null });
    return id;
  };
  const cancel = (id: unknown): void => {
    timers.delete(Number(id));
  };
  const callable = (handler: unknown, args: unknown[]): (() => void) => {
    if (typeof handler !== 'function') {
      throw new TypeError('The v1 sandbox clock only takes function handlers.');
    }
    return () => handler(...args);
  };

  const target = window as Record<string, unknown>;
  target.setTimeout = (handler: unknown, ms?: unknown, ...args: unknown[]) =>
    schedule(callable(handler, args), ms, false);
  target.setInterval = (handler: unknown, ms?: unknown, ...args: unknown[]) =>
    schedule(callable(handler, args), ms, true);
  target.clearTimeout = cancel;
  target.clearInterval = cancel;
  target.requestAnimationFrame = (cb: unknown) =>
    schedule(() => callable(cb, [now])(), FRAME_MS, false);
  target.cancelAnimationFrame = cancel;
  // A per-window object: happy-dom's own `performance` is Node's, shared by
  // every window.
  target.performance = Object.freeze({ now: () => now, timeOrigin: epoch });
  // Date, built inside the sandbox's realm so dates v1 creates are its own.
  // A plain function, not a class, so `Date()` without `new` returns a
  // string as in browsers. It shares Date.prototype, so `instanceof Date`
  // and every method behave as usual; statics (UTC, parse) are inherited.
  const makeDate = vm.runInContext(
    `(getNow) => {
      const RealDate = Date;
      function Date_(...args) {
        if (!new.target) return new RealDate(getNow()).toString();
        return Reflect.construct(RealDate, args.length ? args : [getNow()], new.target);
      }
      Object.setPrototypeOf(Date_, RealDate);
      Object.defineProperty(Date_, 'name', { value: 'Date' });
      Object.defineProperty(Date_, 'length', { value: 7 });
      Date_.prototype = RealDate.prototype;
      Date_.now = () => getNow();
      return Date_;
    }`,
    window as vm.Context,
  ) as (getNow: () => number) => unknown;
  target.Date = makeDate(() => epoch + now);

  const advance = async (ms: number): Promise<void> => {
    const until = now + Math.max(0, ms);
    await drainMicrotasks();
    for (;;) {
      let due: Timer | null = null;
      for (const t of timers.values()) {
        if (t.at <= until && (!due || t.at < due.at || (t.at === due.at && t.id < due.id))) due = t;
      }
      if (!due) break;
      now = Math.max(now, due.at);
      if (due.interval === null) timers.delete(due.id);
      else due.at = now + due.interval;
      try {
        due.fn();
      } catch (error) {
        onError(error);
      }
      await drainMicrotasks();
    }
    now = until;
  };

  return { now: () => now, advance, pending: () => timers.size };
}

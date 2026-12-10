// A manual clock for the fake Claude runtime: time moves only when a test
// calls advance(), timers run in due order, and the promise callbacks they
// start run before the next timer does.
import { setImmediate as nodeSetImmediate } from 'node:timers';

type Timer = { id: number; at: number; fn: () => void };

export type ManualClock = {
  /** Milliseconds since the clock started. */
  now(): number;
  /** The `setTimeout` the fake runtime takes. */
  setTimeout(fn: () => void, ms: number): number;
  /** Runs every timer due within `ms`, in order, then sets the time to now + ms. */
  advance(ms: number): Promise<void>;
};

const drainMicrotasks = (): Promise<void> =>
  new Promise((resolve) => {
    nodeSetImmediate(resolve);
  });

export function createManualClock(onError: (error: unknown) => void): ManualClock {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, Timer>();
  return {
    now: () => now,
    setTimeout(fn, ms) {
      const id = nextId++;
      timers.set(id, { id, at: now + Math.max(0, Number(ms) || 0), fn });
      return id;
    },
    async advance(ms) {
      const until = now + Math.max(0, ms);
      await drainMicrotasks();
      for (;;) {
        let due: Timer | null = null;
        for (const t of timers.values()) {
          if (t.at <= until && (!due || t.at < due.at || (t.at === due.at && t.id < due.id)))
            due = t;
        }
        if (!due) break;
        now = Math.max(now, due.at);
        timers.delete(due.id);
        try {
          due.fn();
        } catch (error) {
          onError(error);
        }
        await drainMicrotasks();
      }
      now = until;
    },
  };
}

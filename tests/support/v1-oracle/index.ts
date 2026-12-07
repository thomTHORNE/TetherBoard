// The v1 oracle: runs the live reference/v1.html script in a fresh happy-dom
// window holding v1's own markup, and hands tests v1's top-level functions and
// state. Differential tests call a new module and the v1 function with the
// same input and compare. See tests/support/README.md.
//
// How it reaches v1's closure: v1 is one `(() => { ... })();`. The loader
// inserts, right after the IIFE body's opening brace and on the same line (so
// line numbers in stack traces still match the reference), one statement:
// an object whose `get`/`set` run a direct `eval` inside the closure. Nothing
// else in the script changes, and the reference file is only read.

import v8 from 'node:v8';
import vm from 'node:vm';
import { Window } from 'happy-dom';
import type { Claude } from '../../../src/types/claude';
import { createFakeClaude } from '../fake-claude/index';
import type { FakeClaudeConfig, FakeClaudeControl } from '../fake-claude/types';
import { installManualClock } from './clock';
import { installLayout, type LayoutFn } from './layout';
import { readV1Source, V1_REFERENCE_PATH, type V1Names } from './source';

export type { V1Names } from './source';
export type { LayoutBox, LayoutFn } from './layout';

/** A v1 function. Arguments and results are v1's own values; cast the result
 * to the type the test expects. */
export type V1Function = (...args: unknown[]) => unknown;

export type V1OracleOptions = {
  /** Gives the page a fake `window.claude` built from this config, running on
   * the sandbox's clock. Omit it for local mode (no `window.claude`), the
   * default. */
  fake?: FakeClaudeConfig;
  /** The page URL (a hash such as `#b-<id>` picks a board). Default
   * `http://127.0.0.1:4174/v1.html`, as the Playwright v1 project serves it. */
  url?: string;
  /** localStorage contents before v1 starts. */
  localStorage?: Record<string, string>;
  /** What Date.now() returns at the sandbox's time 0. Default
   * 2026-01-01T00:00:00Z. */
  epoch?: number;
  /**
   * How v1's uid() gets its ids:
   * - `'sequential'` (default): crypto.randomUUID() counts up, so ids are
   *   predictable ('0000000100', '0000000200', ...);
   * - `'random'`: real UUIDs;
   * - `'no-uuid'`: crypto has no randomUUID, so uid() takes its
   *   Math.random() fallback (seeded, see `random`).
   */
  ids?: 'sequential' | 'random' | 'no-uuid';
  /** Math.random() in the sandbox: a seed (default 1) for a repeatable
   * sequence, or `'native'`. v1 uses it for its save-retry delay (1.5-3 s)
   * and in uid()'s fallback. */
  random?: number | 'native';
  /** window.innerWidth/innerHeight. Default 1280 x 720, Playwright's
   * Desktop Chrome viewport. */
  viewport?: { width: number; height: number };
  /** Element sizes and positions. happy-dom has no layout, so without this
   * every getBoundingClientRect, offset*, client* and scrollHeight is 0. */
  layout?: LayoutFn;
};

export type V1Oracle = {
  /** The sandbox window (v1's `window`). */
  window: Window;
  /** v1's top-level binding names. */
  names: V1Names;
  /** Every top-level function and arrow-function constant, by name:
   * `v1.fn.clean(src)`. Unknown names throw. */
  fn: Readonly<Record<string, V1Function>>;
  /** Reads any top-level binding (state, constant or function). */
  get(name: string): unknown;
  /** Assigns a top-level `let` binding (v1's state). */
  set(name: string, value: unknown): void;
  /** The fake's control surface, when `fake` was given. Its timers run on
   * the sandbox clock, so its `settle()` throws: use `advance()`. */
  fake: FakeClaudeControl | null;
  /** The `window.claude` v1 sees, when `fake` was given. */
  claude: Claude | undefined;
  /** Moves the sandbox clock forward, running due timers in order with
   * microtasks after each. `advance()` (0 ms) lets pending work settle. */
  advance(ms?: number): Promise<void>;
  /** The sandbox clock, in ms since the oracle started. */
  now(): number;
  /** Exceptions thrown by v1 callbacks (timers, events) and errors the fake
   * reported. */
  errors: unknown[];
  /** A deep copy of plain data (objects, arrays, Map, Set, Date) built from
   * the sandbox's own constructors, for code that checks `instanceof`. */
  toV1Realm<T>(value: T): T;
  /** A structured clone of a v1 value built in the test's realm. Vitest's
   * toEqual takes v1's plain objects and arrays as they are, but not its
   * Map and Set; pass those through this first. Functions can't be cloned. */
  toTestRealm<T>(value: T): T;
  /** Closes the window. */
  close(): Promise<void>;
};

const DEFAULT_URL = 'http://127.0.0.1:4174/v1.html';
const DEFAULT_EPOCH = Date.UTC(2026, 0, 1);
const NAME_PARAM = '__v1oName';
const VALUE_PARAM = '__v1oValue';

type Exports = { get(name: string): unknown; set(name: string, value: unknown): void };

/**
 * Starts a fresh, isolated v1: a new window (own DOM, localStorage, clock and
 * fake) running the reference script. Resolves once boot has settled
 * (`advance(0)`). Throws if v1 reported errors while booting.
 */
export async function loadV1Oracle(options: V1OracleOptions = {}): Promise<V1Oracle> {
  const source = readV1Source();
  const { names } = source;
  const all = new Set([...names.functions, ...names.state, ...names.constants]);
  if (all.has(NAME_PARAM) || all.has(VALUE_PARAM)) {
    throw new Error('v1-oracle: v1 declares a name the oracle uses internally');
  }

  const errors: unknown[] = [];
  let fake: FakeClaudeControl | null = null;
  const window = new Window({
    url: options.url ?? DEFAULT_URL,
    width: options.viewport?.width ?? 1280,
    height: options.viewport?.height ?? 720,
    settings: {
      disableJavaScriptFileLoading: true,
      disableCSSFileLoading: true,
      disableIframePageLoading: true,
      navigation: {
        disableMainFrameNavigation: true,
        disableChildFrameNavigation: true,
        disableChildPageNavigation: true,
      },
      // Never reach the network: /_blob/<id> is served from the fake, the
      // rest is 404.
      fetch: {
        interceptor: {
          beforeAsyncRequest: async ({ request, window: w }) => {
            const path = new URL(request.url).pathname;
            const id = path.startsWith('/_blob/') ? decodeURIComponent(path.slice(7)) : null;
            const base64 = id && fake ? await fake.assetBase64(id) : null;
            if (!id || base64 === null || !fake)
              return new w.Response('not found', { status: 404 });
            return new w.Response(Buffer.from(base64, 'base64'), {
              status: 200,
              headers: { 'Content-Type': fake.assetContentType(id) ?? 'application/octet-stream' },
            });
          },
        },
      },
    },
  });
  window.addEventListener('error', (e) => errors.push((e as { error?: unknown }).error ?? e));

  const clock = installManualClock(window, options.epoch ?? DEFAULT_EPOCH, (e) => errors.push(e));
  installCrypto(window, options.ids ?? 'sequential');
  if (options.random !== 'native') installSeededRandom(window, options.random ?? 1);
  if (options.layout) installLayout(window, options.layout);

  const { document } = window;
  document.head.innerHTML = source.headMarkup;
  document.body.innerHTML = source.bodyMarkup;
  for (const [k, v] of Object.entries(options.localStorage ?? {}))
    window.localStorage.setItem(k, v);

  let claude: Claude | undefined;
  if (options.fake) {
    const runtime = createFakeClaude(options.fake, {
      setTimeout: (fn, ms) => window.setTimeout(fn, ms),
      reportError: (e) => errors.push(e),
    });
    // The fake's timers run on the sandbox clock, which only advance() moves:
    // settle() would wait forever.
    fake = Object.freeze({
      ...runtime.control,
      settle: () => {
        throw new Error(
          'v1-oracle: fake.settle() never resolves here, because the fake runs on the ' +
            "sandbox's manual clock. Use v1.advance(ms) instead.",
        );
      },
    });
    claude = runtime.claude;
    if (claude) (window as unknown as { claude: Claude }).claude = claude;
  }

  const key = '__v1Oracle_' + Math.random().toString(36).slice(2);
  const inject =
    `globalThis[${JSON.stringify(key)}] = {` +
    ` get: (${NAME_PARAM}) => eval(${NAME_PARAM}),` +
    ` set: (${NAME_PARAM}, ${VALUE_PARAM}) => { eval(${NAME_PARAM} + ' = ${VALUE_PARAM}'); } };`;
  const code =
    source.script.slice(0, source.bodyStart) + inject + source.script.slice(source.bodyStart);
  const context = window as unknown as vm.Context & Record<string, unknown>;
  try {
    new vm.Script(code, {
      filename: V1_REFERENCE_PATH,
      lineOffset: source.scriptLineOffset,
    }).runInContext(context);
  } catch (e) {
    errors.push(e);
  }
  const exported = context[key] as Exports | undefined;
  delete context[key];
  if (!exported) {
    await window.happyDOM.close();
    throw new Error('v1-oracle: the script did not run', { cause: errors[0] });
  }

  await clock.advance(0);
  if (errors.length) {
    await window.happyDOM.close();
    throw new AggregateError(errors, 'v1-oracle: v1 reported errors while booting');
  }

  const functionNames = new Set(names.functions);
  const stateNames = new Set(names.state);
  const get = (name: string): unknown => {
    if (!all.has(name)) throw new Error(`v1-oracle: v1 has no top-level binding "${name}"`);
    return exported.get(name);
  };
  const fn = new Proxy({} as Record<string, V1Function>, {
    get(_target, prop) {
      if (typeof prop !== 'string' || prop === 'then') return undefined;
      if (!functionNames.has(prop))
        throw new Error(`v1-oracle: v1 has no top-level function "${prop}"`);
      return exported.get(prop);
    },
    has: (_target, prop) => typeof prop === 'string' && functionNames.has(prop),
    ownKeys: () => [...functionNames],
    getOwnPropertyDescriptor: (_target, prop) =>
      typeof prop === 'string' && functionNames.has(prop)
        ? { configurable: true, enumerable: true, value: exported.get(prop) }
        : undefined,
  });
  const copyIntoRealm = vm.runInContext(COPY_SOURCE, context) as (value: unknown) => unknown;

  return {
    window,
    names,
    fn,
    get,
    set: (name, value) => {
      if (!stateNames.has(name)) {
        throw new Error(`v1-oracle: "${name}" is not one of v1's top-level let bindings`);
      }
      exported.set(name, value);
    },
    fake,
    claude,
    advance: (ms = 0) => clock.advance(ms),
    now: clock.now,
    errors,
    toV1Realm: <T>(value: T) => copyIntoRealm(value) as T,
    toTestRealm: <T>(value: T) => v8.deserialize(v8.serialize(value)) as T,
    close: () => window.happyDOM.close(),
  };
}

/** Deep copy into the realm it is evaluated in. */
const COPY_SOURCE = `(function copy(v) {
  if (v === null || typeof v !== 'object') return v;
  const tag = Object.prototype.toString.call(v);
  if (tag === '[object Array]') return Array.from(v, copy);
  if (tag === '[object Map]') return new Map(Array.from(v, (e) => [copy(e[0]), copy(e[1])]));
  if (tag === '[object Set]') return new Set(Array.from(v, copy));
  if (tag === '[object Date]') return new Date(v.getTime());
  const o = {};
  for (const k of Object.keys(v)) o[k] = copy(v[k]);
  return o;
})`;

/** Replaces the window's `crypto` (Node's webcrypto, shared by every
 * window) with a per-window object. In `'sequential'` mode randomUUID counts
 * up; v1's uid() keeps the first 10 hex digits, so the counter goes there. */
function installCrypto(window: Window, ids: 'sequential' | 'random' | 'no-uuid'): void {
  const real = window.crypto;
  let n = 0;
  const sequential = (): string => {
    n += 1;
    const hex = n.toString(16).padStart(8, '0');
    return `${hex}-0000-4000-8000-000000000000`;
  };
  const crypto: Record<string, unknown> = {
    getRandomValues: (array: Uint8Array<ArrayBuffer>) => real.getRandomValues(array),
    subtle: real.subtle,
  };
  if (ids === 'sequential') crypto.randomUUID = sequential;
  if (ids === 'random') crypto.randomUUID = () => real.randomUUID();
  (window as unknown as { crypto: unknown }).crypto = Object.freeze(crypto);
}

/** A repeatable Math.random (mulberry32) in the sandbox's own Math object;
 * every VM context has its own intrinsics, so Node's Math is untouched. */
function installSeededRandom(window: Window, seed: number): void {
  vm.runInContext(
    `((seed) => {
      let a = seed >>> 0;
      Math.random = function random() {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    })(${Number(seed) | 0})`,
    window as unknown as vm.Context,
  );
}

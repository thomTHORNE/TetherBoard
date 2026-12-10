// Snapshots of what a module answered. The tests used to compare the module
// with v1; now they record the module's own answer in a Vitest snapshot
// (`__snapshots__/<file>.snap`), which was written while the module still
// agreed with v1. `vitest -u` rewrites it when behaviour changes on purpose,
// and the diff is the review.
//
// What goes in is `show(value)`: a text that loses nothing the old comparisons
// looked at. -0, NaN, +-Infinity, undefined, bigint, array holes, Map and Set
// (with insertion order), the key order of every object and undefined-valued
// keys all show; a string is always quoted, so "5" and 5 never read alike.
import { afterEach, beforeEach } from 'vitest';
import { errorName } from './common';

export const WIDTH = 200;
const REPEAT = /^(.)\1{23,}$/su;
const REPEAT_G = /(.)\1{23,}/gsu;

/** No lone surrogate (encodeURIComponent throws on one). */
function isWellFormed(text: string): boolean {
  try {
    encodeURIComponent(text);
    return true;
  } catch {
    return false;
  }
}

const tag = (v: unknown): string => Object.prototype.toString.call(v);

function isPlainObject(v: object): boolean {
  if (tag(v) !== '[object Object]') return false;
  const proto = Object.getPrototypeOf(v) as object | null;
  // A prototype whose own prototype is null is some realm's Object.prototype.
  return proto === null || Object.getPrototypeOf(proto) === null;
}

function scalar(v: unknown): string | null {
  switch (typeof v) {
    case 'undefined':
      return 'undefined';
    case 'boolean':
      return String(v);
    case 'string': {
      // A long run of one character (the generators pad strings to test
      // length limits) is written once, with its length after the quotes:
      // `"x" * 80`. Nothing else can put text after a closing quote, so the
      // two forms cannot be confused.
      const run = REPEAT.exec(v);
      if (run) return `${JSON.stringify(run[1])} * ${[...v].length}`;
      // Well-formed: a lone surrogate is written as an escape, never lost.
      return JSON.stringify(v);
    }
    case 'number':
      return Object.is(v, -0) ? '-0' : String(v);
    case 'bigint':
      return `${v}n`;
    case 'symbol':
      return 'Symbol()';
    case 'function':
      return '[Function]';
    default:
      return v === null ? 'null' : null;
  }
}

type Group = {
  open: string;
  close: string;
  /** Joins the two items of a key-value pair (a group with no brackets). */
  sep?: string;
  items: (string | Group)[];
};

/** The value as a tree of one-line pieces, so the printer can break only what is too wide. */
function build(value: unknown, stack: object[]): string | Group {
  const s = scalar(value);
  if (s !== null) return s;
  const obj = value as object;
  if (stack.includes(obj)) throw new Error('show: circular value');
  stack.push(obj);
  try {
    if (Array.isArray(obj)) {
      const items: (string | Group)[] = [];
      for (let i = 0; i < obj.length; i++) items.push(i in obj ? build(obj[i], stack) : '<hole>');
      return { open: '[', close: ']', items };
    }
    const t = tag(obj);
    if (t === '[object Map]') {
      const items = [...(obj as Map<unknown, unknown>)].map(([k, v]): string | Group => ({
        open: '',
        close: '',
        sep: ' => ',
        items: [build(k, stack), build(v, stack)],
      }));
      return { open: 'Map {', close: '}', items };
    }
    if (t === '[object Set]') {
      const items = [...(obj as Set<unknown>)].map((v) => build(v, stack));
      return { open: 'Set {', close: '}', items };
    }
    if (!isPlainObject(obj)) throw new Error(`show: unsupported value ${t}`);
    const rec = obj as Record<string, unknown>;
    const items = Object.keys(rec).map((k): string | Group => ({
      open: '',
      close: '',
      sep: ': ',
      items: [JSON.stringify(k), build(rec[k], stack)],
    }));
    return { open: '{', close: '}', items };
  } finally {
    stack.pop();
  }
}

function inline(g: string | Group): string {
  if (typeof g === 'string') return g;
  if (g.sep !== undefined) return g.items.map(inline).join(g.sep);
  return g.items.length
    ? `${g.open}${g.items.map(inline).join(', ')}${g.close}`
    : `${g.open}${g.close}`;
}

function print(g: string | Group, indent: string): string {
  const one = inline(g);
  if (typeof g === 'string' || indent.length + one.length <= WIDTH) return one;
  if (g.sep !== undefined) {
    // A pair too wide for one line: the key, then the value broken up.
    const [k, v] = g.items as [string | Group, string | Group];
    return `${inline(k)}${g.sep}${print(v, indent)}`;
  }
  const inner = `${indent}  `;
  const lines = g.items.map((item) => `${inner}${print(item, inner)}`);
  return `${g.open}\n${lines.join(',\n')}\n${indent}${g.close}`;
}

/** The text a snapshot holds for `value` (see the header of this file). */
export function show(value: unknown): string {
  return print(build(value, []), '');
}

/** The answers of one test, in the order the test got them, as one text. */
export class SnapLog {
  private readonly entries: { label: string | null; text: string }[] = [];

  /** Records `value`. `label` (default: the entry's index, when there are several) heads the entry. */
  add(value: unknown, label?: string | number): this {
    this.entries.push({ label: label === undefined ? null : String(label), text: show(value) });
    return this;
  }

  /** Records a text that is JSON (a saved board body) as it is, so its own key order reads naturally. */
  addJson(json: string, label?: string | number): this {
    // Well-formed text only: a lone surrogate would not survive the snapshot file.
    if (!isWellFormed(json)) throw new Error('addJson: text is not well-formed');
    // A run of one character is written once, with its length: `x⟦×80⟧`.
    // The brackets must not occur in the text itself, or the form would be ambiguous.
    if (json.includes('⟦')) throw new Error('addJson: the text contains the run marker');
    const text = json.replace(REPEAT_G, (run, ch: string) => `${ch}⟦×${[...run].length}⟧`);
    this.entries.push({ label: label === undefined ? null : String(label), text });
    return this;
  }

  get size(): number {
    return this.entries.length;
  }

  text(): string {
    if (this.entries.length === 1 && this.entries[0]?.label === null)
      return (this.entries[0] as { text: string }).text;
    return this.entries
      .map((e, i) => {
        const label = e.label ?? String(i);
        return e.text.includes('\n')
          ? `${label}:\n${e.text.replace(/^/gm, '  ')}`
          : `${label}: ${e.text}`;
      })
      .join('\n');
  }
}

export type Snapshotter = {
  /** Records `value` for the running test (see SnapLog.add). */
  add(value: unknown, label?: string | number): void;
  /** Records a JSON text for the running test (see SnapLog.addJson). */
  addJson(json: string, label?: string | number): void;
};

/**
 * Call once at the top of a test file, like a `describe`. Whatever a test
 * records through the returned object is matched against that test's snapshot
 * when the test ends; a test that records nothing has no snapshot, and a test
 * that already failed is not matched (its failure is the message). One
 * snapshot per test, so a test that makes hundreds of calls still has one
 * entry to review.
 */
export function useSnapshot(): Snapshotter {
  let log = new SnapLog();
  beforeEach(() => {
    log = new SnapLog();
  });
  afterEach(({ expect: testExpect, task }) => {
    if (task.result?.errors?.length || !log.size) return;
    testExpect(log.text()).toMatchSnapshot();
  });
  return {
    add: (value, label) => void log.add(value, label),
    addJson: (json, label) => void log.addJson(json, label),
  };
}

/** What a call did: `{ ok: value }`, or `{ threw: name }` for what it threw.
 * The name stands for the error: its message is not behaviour the tests pin. */
export type Outcome = { ok: unknown } | { threw: string };

export function outcome(fn: () => unknown): Outcome {
  try {
    return { ok: fn() };
  } catch (e) {
    return { threw: errorName(e) };
  }
}

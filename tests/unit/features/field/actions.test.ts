// The table of actions (docs/proposals/toolbar.md section 3) against the rows in index.html.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { ACTIONS } from '../../../../src/features/field/actions';

const html = readFileSync('index.html', 'utf8');
const keyed = ACTIONS.filter((a) => a.key);

describe('ACTIONS', () => {
  test('every key and every name is used once', () => {
    for (const all of [keyed.map((a) => a.key), ACTIONS.map((a) => a.name)])
      expect(new Set(all).size).toBe(all.length);
    expect(keyed.map((a) => a.key).join('')).toBe('nflid v0sxb');
  });

  test('each key is the one its row shows', () => {
    for (const a of keyed) {
      const row = html.slice(html.indexOf(`id="${a.control.slice(1)}"`));
      const shown = /<kbd>([^<]*)<\/kbd>/.exec(row)?.[1];
      expect(shown?.toLowerCase()).toBe(a.key === ' ' ? 'space' : a.key);
    }
  });

  test('the list has no rows for features that are not built', () => {
    expect(html).not.toMatch(/class="act" aria-disabled|>Planned</);
  });

  test('every shared icon is drawn somewhere in the page', () => {
    const results = readFileSync('src/features/field/results.ts', 'utf8');
    const used = [...(html + results).matchAll(/<use href="#([^"]+)"/g)].map((m) => m[1]);
    expect(used).toContain('i-card');
    for (const id of used) expect(html).toContain(`id="${id}"`);
  });
});

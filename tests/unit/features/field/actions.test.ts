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
    expect(keyed.map((a) => a.key).join('')).toBe('nfli v0sxb');
  });

  test('each key is the one its row shows', () => {
    for (const a of keyed) {
      const row = html.slice(html.indexOf(`id="${a.control.slice(1)}"`));
      const shown = /<kbd>([^<]*)<\/kbd>/.exec(row)?.[1];
      expect(shown?.toLowerCase()).toBe(a.key === ' ' ? 'space' : a.key);
    }
  });

  test('planned rows are not in it', () => {
    const planned = [...html.matchAll(/aria-disabled="true">.*?<span>([^<]*)<\/span>/g)].map(
      (m) => m[1],
    );
    expect(planned).toHaveLength(2);
    for (const p of planned) expect(ACTIONS.map((a) => a.name)).not.toContain(p);
  });
});

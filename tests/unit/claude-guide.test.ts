// The Claude guide (docs/claude-guide.md): it must name every storage key,
// status, lens and feature folder, so a feature can't land without a guide
// entry; and the build helper that embeds it and the data contract
// (docs/board-format.md) in dist/index.html must keep them verbatim and inert.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as keys from '../../src/schema/keys';
import { THEME_KEY } from '../../src/features/theme/theme';
import { LENSES, STATUSES, statusLabel } from '../../src/status/status';
import {
  EMBEDDED_DOCS,
  buildCommit,
  docBlock,
  embeddedBlocks,
  injectDocs,
} from '../../scripts/embed-docs.mjs';

const root = join(__dirname, '..', '..');
const guide = (): string => readFileSync(join(root, 'docs/claude-guide.md'), 'utf8');
/** The feature map row that starts with `| <name> |`. */
const row = (name: string): string =>
  guide()
    .split('\n')
    .find((l) => l.startsWith(`| ${name} |`)) ?? '';

describe('the guide names everything it must', () => {
  it('every storage key and the db collection', () => {
    const values = [...Object.values(keys), THEME_KEY].filter((v) => typeof v === 'string');
    expect(values.length).toBeGreaterThan(8);
    const text = guide();
    expect(values.filter((v) => !text.includes(v))).toEqual([]);
  });

  it('every status, in the card status row', () => {
    const r = row('Card status');
    expect(STATUSES.map(statusLabel).filter((l) => !r.includes(l))).toEqual([]);
  });

  it('every lens, in the lens row', () => {
    const r = row('Lens');
    const label = (l: string): string => l[0]!.toUpperCase() + l.slice(1);
    expect(LENSES.map(label).filter((l) => !r.includes(l))).toEqual([]);
  });

  it('every folder under src/features', () => {
    const dirs = readdirSync(join(root, 'src', 'features'), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
    expect(dirs.length).toBeGreaterThan(15);
    const text = guide();
    expect(dirs.filter((d) => !text.includes(`features/${d}`))).toEqual([]);
  });

  it('every embedded block, so a reader of the page can find the others', () => {
    const text = guide();
    expect(EMBEDDED_DOCS.filter((d) => !text.includes(`#${d.id}`))).toEqual([]);
  });
});

describe('embedding the guide and the data contract', () => {
  const page = '<meta charset="utf-8">\n<title>Tether Board</title>\n<meta name="x">\n<div></div>';

  it('embeds the guide, then the board format', () => {
    expect(EMBEDDED_DOCS).toEqual([
      { id: 'claude-guide', source: 'docs/claude-guide.md' },
      { id: 'claude-board-format', source: 'docs/board-format.md' },
    ]);
  });

  it('puts one inert block per document, verbatim, right after the title, in order', () => {
    const g = '# Guide\n\n  indented  line\n\ttab\n';
    const f = '# Format\n\n| a | b |\n';
    const html = injectDocs(page, [g, f], 'abc1234');
    expect(html).toBe(
      '<meta charset="utf-8">\n<title>Tether Board</title>\n' +
        '<script type="text/markdown" id="claude-guide" data-commit="abc1234">\n' +
        g +
        '</script>\n' +
        '<script type="text/markdown" id="claude-board-format" data-commit="abc1234">\n' +
        f +
        '</script>\n<meta name="x">\n<div></div>',
    );
    expect(embeddedBlocks(html)).toEqual([
      { id: 'claude-guide', type: 'text/markdown', commit: 'abc1234', text: g },
      { id: 'claude-board-format', type: 'text/markdown', commit: 'abc1234', text: f },
    ]);
  });

  it('refuses a document that would close its block early, in any case', () => {
    ['a </script> b', 'a </SCRIPT b', 'a </Script\n'].forEach((md) =>
      expect(() => docBlock(EMBEDDED_DOCS[1]!, md, 'abc1234')).toThrow(
        /board-format\.md.*<\/script/i,
      ),
    );
  });

  it('needs one text per document and exactly one title', () => {
    expect(() => injectDocs(page, ['x'], 'abc1234')).toThrow(/2 documents/);
    expect(() => injectDocs('<div></div>', ['x', 'y'], 'abc1234')).toThrow(/title/);
    expect(() => injectDocs('<title>a</title>\n<title>b</title>\n', ['x', 'y'], 'abc1234')).toThrow(
      /title/,
    );
  });

  it('stamps the commit from CI, else git, else "unknown"', () => {
    const git = (): string => 'def5678\n';
    expect(buildCommit({ GITHUB_SHA: '0123456789abcdef0123456789abcdef01234567' }, git)).toBe(
      '0123456',
    );
    expect(buildCommit({}, git)).toBe('def5678');
    expect(
      buildCommit({}, () => {
        throw new Error('no git');
      }),
    ).toBe('unknown');
    expect(buildCommit({}, () => 'not a sha')).toBe('unknown');
  });
});

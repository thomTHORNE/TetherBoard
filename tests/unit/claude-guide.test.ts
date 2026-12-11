// The Claude guide (docs/claude-guide.md): it must name every storage key,
// status, lens and feature folder, so a feature can't land without a guide
// entry; and the build helper that embeds it in dist/index.html must keep it
// verbatim and inert.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as keys from '../../src/schema/keys';
import { THEME_KEY } from '../../src/features/theme/theme';
import { LENSES, STATUSES, statusLabel } from '../../src/status/status';
import { GUIDE_SOURCE, guideBlock, guideBlocks, injectGuide } from '../../scripts/claude-guide.mjs';

const root = join(__dirname, '..', '..');
const guide = (): string => readFileSync(join(root, GUIDE_SOURCE), 'utf8');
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
});

describe('embedding the guide', () => {
  const page = '<meta charset="utf-8">\n<title>Tether Board</title>\n<meta name="x">\n<div></div>';

  it('puts one inert block, verbatim, right after the title', () => {
    const md = '# Guide\n\n  indented  line\n\ttab\n\n| a | b |\n';
    const html = injectGuide(page, md);
    expect(html).toBe(
      '<meta charset="utf-8">\n<title>Tether Board</title>\n' +
        '<script type="text/markdown" id="claude-guide">\n' +
        md +
        '</script>\n<meta name="x">\n<div></div>',
    );
    expect(guideBlocks(html)).toEqual([{ type: 'text/markdown', text: md, afterTitle: true }]);
  });

  it('refuses a guide that would close the block early, in any case', () => {
    ['a </script> b', 'a </SCRIPT b', 'a </Script\n'].forEach((md) =>
      expect(() => guideBlock(md)).toThrow(/<\/script/i),
    );
  });

  it('needs exactly one title to place it after', () => {
    expect(() => injectGuide('<div></div>', 'x')).toThrow(/title/);
    expect(() => injectGuide('<title>a</title><title>b</title>', 'x')).toThrow(/title/);
  });

  it('finds every block and where it is', () => {
    const one = guideBlock('x\n');
    expect(guideBlocks('<div></div>')).toEqual([]);
    expect(guideBlocks('<title>t</title>\n' + one + one).map((b) => b.afterTitle)).toEqual([
      true,
      false,
    ]);
    expect(guideBlocks('<script type="module" id="claude-guide">x</script>')[0]?.type).toBe(
      'module',
    );
  });
});

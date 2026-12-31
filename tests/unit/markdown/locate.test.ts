// Where a place in the formatted view is in the description's own text.
import { describe, expect, it } from 'vitest';
import { sourceOffset } from '../../../src/markdown/locate';

/** The source with | where character `at` of the `run`th shown piece is. */
const mark = (src: string, runs: string[], run: number, at: number): string => {
  const p = sourceOffset(src, runs, run, at);
  return src.slice(0, p) + '|' + src.slice(p);
};

describe('sourceOffset', () => {
  it('skips the marks around formatted text', () => {
    const src = '## Plan\n- [x] ship **beta** now';
    const runs = ['Plan', 'ship ', 'beta', ' now'];
    expect(mark(src, runs, 0, 0)).toBe('## |Plan\n- [x] ship **beta** now');
    expect(mark(src, runs, 2, 2)).toBe('## Plan\n- [x] ship **be|ta** now');
    expect(mark(src, runs, 3, 4)).toBe('## Plan\n- [x] ship **beta** now|');
  });

  it('does not mistake a link address, a box or a rule line for shown text', () => {
    expect(mark('[a](b.md). c', ['a', '. c'], 1, 0)).toBe('[a](b.md)|. c');
    expect(mark('- [x] x', ['x'], 0, 1)).toBe('- [x] x|');
    expect(mark('|a|b|\n|---|---|\n|-|c|', ['a', 'b', '-', 'c'], 2, 1)).toBe(
      '|a|b|\n|---|---|\n|-||c|',
    );
    expect(mark('```a\na\n```', ['a'], 0, 0)).toBe('```a\n|a\n```');
  });

  it('finds text whose marks are escaped, and repeated words in order', () => {
    expect(mark('\\*a\\* b', ['*a* b'], 0, 3)).toBe('\\*a\\*| b');
    expect(mark('the\n\nthe', ['the', 'the'], 1, 1)).toBe('the\n\nt|he');
  });

  it('finds the place in a code block, spacing and addresses included', () => {
    const src = 'a\n```\n  x [a](b.md)\ny\n```';
    expect(mark(src, ['a', '  x [a](b.md)\ny'], 1, 9)).toBe('a\n```\n  x [a](b|.md)\ny\n```');
  });

  it('falls back to the end of the text', () => {
    expect(sourceOffset('abc', ['zzz'], 0, 1)).toBe(3);
    expect(sourceOffset('abc', [], 0, 0)).toBe(3);
  });
});

// Card numbers as links in comments (docs/proposals/card-comments.md section 2).
import { describe, expect, it } from 'vitest';
import { linkCards } from '../../../src/comments/refs';
import { parseMarkdown, type MdBlock } from '../../../src/markdown/markdown';

const NUMS = new Set([4, 14]);
const link = (text: string): MdBlock[] => linkCards(parseMarkdown(text), NUMS);
const line = (text: string): unknown => {
  const b = link(text)[0];
  return b.t === 'p' ? b.lines[0] : b;
};
const t = (v: string) => ({ t: 'text', v });
const c = (num: number) => ({ t: 'card', num });

describe('linkCards', () => {
  it('links the numbers of cards on the board', () => {
    expect(line('See #14, then #4.')).toEqual([t('See '), c(14), t(', then '), c(4), t('.')]);
    expect(line('#14')).toEqual([c(14)]);
    expect(line('(#14)')).toEqual([t('('), c(14), t(')')]);
  });

  it.each(['#15', '#014', 'a#14', '##14', '#14b', 'x/#14', '&#14;', '# 14', '#99999999999'])(
    'leaves %s as text',
    (text) => {
      expect(JSON.stringify(link('Is ' + text))).not.toContain('"card"');
    },
  );

  it('leaves code and other links alone, and reaches into bold', () => {
    const out = JSON.stringify(
      link('`#14` and [see #14](https://a.example) and https://a.example/#14'),
    );
    expect(out).not.toContain('"card"');
    expect(line('**#14**')).toEqual([{ t: 'b', c: [c(14)] }]);
  });

  it('leaves code blocks, dividers and links to files alone', () => {
    const src = '```\n#14\n```\n---\n[#14](a.md)';
    expect(link(src)).toEqual(parseMarkdown(src));
  });

  it('works in every kind of block', () => {
    const text = [
      '# #14',
      '> #14',
      '- [ ] #14',
      '  - #14',
      '',
      '| #14 | b |',
      '|---|---|',
      '| a | #14 |',
    ];
    expect(JSON.stringify(link(text.join('\n'))).match(/"card"/g)).toHaveLength(6);
  });

  it('does not change what it was given', () => {
    const blocks = parseMarkdown('- #14\n  - #4');
    const before = JSON.stringify(blocks);
    linkCards(blocks, NUMS);
    expect(JSON.stringify(blocks)).toBe(before);
  });
});

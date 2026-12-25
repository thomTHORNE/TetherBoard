// The description markdown parser: what formats, and what plain text written
// before markdown existed keeps as typed.
import { describe, expect, it } from 'vitest';
import { parseInline, parseMarkdown } from '../../../src/markdown/markdown';

const text = (v: string) => ({ t: 'text', v });

describe('parseInline', () => {
  it('bold, italic (both markers), strike and code', () => {
    expect(parseInline('**b** *i* _j_ ~~s~~ `c`')).toEqual([
      { t: 'b', c: [text('b')] },
      text(' '),
      { t: 'i', c: [text('i')] },
      text(' '),
      { t: 'i', c: [text('j')] },
      text(' '),
      { t: 's', c: [text('s')] },
      text(' '),
      { t: 'code', v: 'c' },
    ]);
  });

  it('nests emphasis, and an italic around a bold closes at its own marker', () => {
    expect(parseInline('**a *b* c**')).toEqual([
      { t: 'b', c: [text('a '), { t: 'i', c: [text('b')] }, text(' c')] },
    ]);
    expect(parseInline('*a **b** c*')).toEqual([
      { t: 'i', c: [text('a '), { t: 'b', c: [text('b')] }, text(' c')] },
    ]);
  });

  it('code is literal inside', () => {
    expect(parseInline('`**not bold**`')).toEqual([{ t: 'code', v: '**not bold**' }]);
  });

  it('leaves plain text as typed: markers inside words, spaced or unclosed markers', () => {
    for (const s of [
      '2*3*4',
      'snake_case_name',
      'a * b * c',
      '**unclosed',
      'price: 5 * 3',
      '* not a list here',
      '~ ~ tilde',
      '``',
    ])
      expect(parseInline(s)).toEqual([text(s)]);
  });

  it('markup is just text', () => {
    expect(parseInline('Use <b>plain</b> words & "quotes"')).toEqual([
      text('Use <b>plain</b> words & "quotes"'),
    ]);
  });

  it('backslash escapes a marker', () => {
    expect(parseInline('\\*not italic\\*')).toEqual([text('*not italic*')]);
  });

  it('links need an http(s) address; anything else stays text', () => {
    expect(parseInline('[docs](https://example.com/a?b=1)')).toEqual([
      { t: 'a', href: 'https://example.com/a?b=1', c: [text('docs')] },
    ]);
    expect(parseInline('[x](javascript:alert(1))')).toEqual([text('[x](javascript:alert(1))')]);
    expect(parseInline('[x](data:text/html,hi)')).toEqual([text('[x](data:text/html,hi)')]);
    expect(parseInline('[**bold** link](http://a.b)')).toEqual([
      { t: 'a', href: 'http://a.b', c: [{ t: 'b', c: [text('bold')] }, text(' link')] },
    ]);
  });

  it('a link to a file or a heading keeps its label and path; other brackets stay text', () => {
    expect(parseInline('[Terms](Foundation.md#terms)')).toEqual([
      { t: 'file', path: 'Foundation.md#terms', c: [text('Terms')] },
    ]);
    expect(parseInline('[a](../Learning/Glossary.md) [**b**](#authority)')).toEqual([
      { t: 'file', path: '../Learning/Glossary.md', c: [text('a')] },
      text(' '),
      { t: 'file', path: '#authority', c: [{ t: 'b', c: [text('b')] }] },
    ]);
    for (const s of ['[x](later)', 'f[i](a.b)', '[x](mailto:a@b.co)', '[x](C:/a.txt)', '[x]()'])
      expect(parseInline(s)).toEqual([text(s)]);
  });

  it('bare addresses link, without the sentence punctuation after them', () => {
    expect(parseInline('See https://example.com/x.')).toEqual([
      text('See '),
      { t: 'a', href: 'https://example.com/x', c: [text('https://example.com/x')] },
      text('.'),
    ]);
    expect(parseInline('(at https://a.io)')).toEqual([
      text('(at '),
      { t: 'a', href: 'https://a.io', c: [text('https://a.io')] },
      text(')'),
    ]);
    expect(parseInline('ftp://a.b and xhttps://a.b')).toEqual([text('ftp://a.b and xhttps://a.b')]);
  });
});

describe('parseMarkdown', () => {
  it('a single newline is a line break inside one paragraph; a blank line starts another', () => {
    expect(parseMarkdown('Target: end of the quarter.\nOwner: web team.\n\nNext')).toEqual([
      { t: 'p', lines: [[text('Target: end of the quarter.')], [text('Owner: web team.')]] },
      { t: 'p', lines: [[text('Next')]] },
    ]);
  });

  it('bullets, numbers (keeping the first number) and checklists, with source lines', () => {
    expect(parseMarkdown('- a\n* b\n\n3. c\n4) d\n- [ ] todo\n- [x] done')).toEqual([
      {
        t: 'ul',
        items: [
          { c: [text('a')], line: 0 },
          { c: [text('b')], line: 1 },
        ],
      },
      {
        t: 'ol',
        start: 3,
        items: [
          { c: [text('c')], line: 3 },
          { c: [text('d')], line: 4 },
        ],
      },
      {
        t: 'ul',
        items: [
          { c: [text('todo')], task: false, line: 5 },
          { c: [text('done')], task: true, line: 6 },
        ],
      },
    ]);
  });

  it('quotes merge their lines; a paragraph after a list is its own block', () => {
    expect(parseMarkdown('> one\n> two\n- item\nafter')).toEqual([
      { t: 'quote', lines: [[text('one')], [text('two')]] },
      { t: 'ul', items: [{ c: [text('item')], line: 2 }] },
      { t: 'p', lines: [[text('after')]] },
    ]);
  });

  it('a dash or number without a space after it is not a list', () => {
    expect(parseMarkdown('-5 degrees\n2024.')).toEqual([
      { t: 'p', lines: [[text('-5 degrees')], [text('2024.')]] },
    ]);
  });

  it('empty and blank text has no blocks', () => {
    expect(parseMarkdown('')).toEqual([]);
    expect(parseMarkdown(' \n\n  ')).toEqual([]);
  });
});

describe('headings', () => {
  it('#, ## and ### are headings, with inline formatting and without closing hashes', () => {
    expect(parseMarkdown('# Goals\n## Next *steps* ##\n### Small')).toEqual([
      { t: 'h', level: 1, c: [text('Goals')] },
      { t: 'h', level: 2, c: [text('Next '), { t: 'i', c: [text('steps')] }] },
      { t: 'h', level: 3, c: [text('Small')] },
    ]);
  });

  it('a heading ends the paragraph above it', () => {
    expect(parseMarkdown('intro\n# Title\nbody')).toEqual([
      { t: 'p', lines: [[text('intro')]] },
      { t: 'h', level: 1, c: [text('Title')] },
      { t: 'p', lines: [[text('body')]] },
    ]);
  });

  it('a hash without a space, five or more hashes, and a bare # stay text', () => {
    expect(parseMarkdown('#3 is next\n#tag\n##### deep\n#')).toEqual([
      { t: 'p', lines: [[text('#3 is next')], [text('#tag')], [text('##### deep')], [text('#')]] },
    ]);
  });

  it('#### is the smallest heading', () => {
    expect(parseMarkdown('#### Small')).toEqual([{ t: 'h', level: 4, c: [text('Small')] }]);
  });
});

describe('nested lists', () => {
  it('an item indented two or more spaces nests under the item above, any depth', () => {
    expect(parseMarkdown('- a\n  - b\n    - c\n- d')).toEqual([
      {
        t: 'ul',
        items: [
          {
            c: [text('a')],
            line: 0,
            sub: [
              {
                t: 'ul',
                items: [
                  {
                    c: [text('b')],
                    line: 1,
                    sub: [{ t: 'ul', items: [{ c: [text('c')], line: 2 }] }],
                  },
                ],
              },
            ],
          },
          { c: [text('d')], line: 3 },
        ],
      },
    ]);
  });

  it('nested levels mix numbers, bullets and checklists; a tab counts as four spaces', () => {
    expect(parseMarkdown('1. plan\n\t- [ ] draft\n\t- [x] review\n2. ship')).toEqual([
      {
        t: 'ol',
        start: 1,
        items: [
          {
            c: [text('plan')],
            line: 0,
            sub: [
              {
                t: 'ul',
                items: [
                  { c: [text('draft')], task: false, line: 1 },
                  { c: [text('review')], task: true, line: 2 },
                ],
              },
            ],
          },
          { c: [text('ship')], line: 3 },
        ],
      },
    ]);
  });

  it('a different kind of list at the same nested level is a sibling list', () => {
    expect(parseMarkdown('- a\n  - b\n  1. c')).toEqual([
      {
        t: 'ul',
        items: [
          {
            c: [text('a')],
            line: 0,
            sub: [
              { t: 'ul', items: [{ c: [text('b')], line: 1 }] },
              { t: 'ol', start: 1, items: [{ c: [text('c')], line: 2 }] },
            ],
          },
        ],
      },
    ]);
  });

  it('one space of indent is still the same level; four spaces with no list above is text', () => {
    expect(parseMarkdown('- a\n - b')).toEqual([
      {
        t: 'ul',
        items: [
          { c: [text('a')], line: 0 },
          { c: [text('b')], line: 1 },
        ],
      },
    ]);
    expect(parseMarkdown('    - code-like')).toEqual([
      { t: 'p', lines: [[text('    - code-like')]] },
    ]);
  });
});

describe('tables', () => {
  it('a header row, a rule with alignment, and body rows', () => {
    expect(
      parseMarkdown(
        '| Who | Done |  Score |\n|:---|:---:|---:|\n| Ana | **yes** | 3 |\n| Bo | no | 10 |',
      ),
    ).toEqual([
      {
        t: 'table',
        align: ['left', 'center', 'right'],
        head: [[text('Who')], [text('Done')], [text('Score')]],
        rows: [
          [[text('Ana')], [{ t: 'b', c: [text('yes')] }], [text('3')]],
          [[text('Bo')], [text('no')], [text('10')]],
        ],
      },
    ]);
  });

  it('outer pipes are optional; short rows are padded, long rows cut, \\| is a literal pipe', () => {
    expect(parseMarkdown('a | b\n--- | ---\n1 |\n1 | 2 | 3\nx \\| y | z')).toEqual([
      {
        t: 'table',
        align: [null, null],
        head: [[text('a')], [text('b')]],
        rows: [
          [[text('1')], []],
          [[text('1')], [text('2')]],
          [[text('x | y')], [text('z')]],
        ],
      },
    ]);
  });

  it('the table ends at a blank line or a line without a pipe', () => {
    expect(parseMarkdown('|a|\n|-|\n|1|\nafter')).toEqual([
      { t: 'table', align: [null], head: [[text('a')]], rows: [[[text('1')]]] },
      { t: 'p', lines: [[text('after')]] },
    ]);
  });

  it('a pipe without a matching rule line below is plain text', () => {
    expect(parseMarkdown('Yes | No\nmaybe')).toEqual([
      { t: 'p', lines: [[text('Yes | No')], [text('maybe')]] },
    ]);
    expect(parseMarkdown('a | b\n---')).toEqual([
      { t: 'p', lines: [[text('a | b')]] },
      { t: 'hr' },
    ]);
  });
});

describe('code blocks', () => {
  it('keeps spacing, blank lines and marks as typed between the fences', () => {
    expect(parseMarkdown('a\n```\n x  **y**\n\n# z\n- [ ] t\n```\nb')).toEqual([
      { t: 'p', lines: [[text('a')]] },
      { t: 'pre', v: ' x  **y**\n\n# z\n- [ ] t' },
      { t: 'p', lines: [[text('b')]] },
    ]);
  });

  it('takes a language name, a longer fence around a shorter one, and an indented fence', () => {
    expect(parseMarkdown('```css\na\n```')).toEqual([{ t: 'pre', v: 'a' }]);
    expect(parseMarkdown('````\n```\na\n```\n````')).toEqual([{ t: 'pre', v: '```\na\n```' }]);
    expect(parseMarkdown('- a\n  ```\n  b\n    c\n  ```')[1]).toEqual({ t: 'pre', v: 'b\n  c' });
  });

  it('a fence that is never closed stays as typed', () => {
    expect(parseMarkdown('```\na')).toEqual([{ t: 'p', lines: [[text('```')], [text('a')]] }]);
  });
});

describe('divider lines', () => {
  it('three or more dashes on their own line, also right under text', () => {
    expect(parseMarkdown('a\n---\n-----')).toEqual([
      { t: 'p', lines: [[text('a')]] },
      { t: 'hr' },
      { t: 'hr' },
    ]);
    expect(parseMarkdown('--')).toEqual([{ t: 'p', lines: [[text('--')]] }]);
  });
});

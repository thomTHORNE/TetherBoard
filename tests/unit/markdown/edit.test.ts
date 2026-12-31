// Editing helpers for markdown descriptions.
import { describe, expect, it } from 'vitest';
import {
  continueList,
  indentItems,
  insertLink,
  toggleTask,
  wrapSelection,
} from '../../../src/markdown/edit';
import type { TextEdit } from '../../../src/markdown/edit';

/** The text after the edit, with the selection marked as [ ]. */
function apply(value: string, e: TextEdit | null): string {
  if (!e) return 'null';
  const v = value.slice(0, e.from) + e.insert + value.slice(e.to);
  return v.slice(0, e.selStart) + '[' + v.slice(e.selStart, e.selEnd) + ']' + v.slice(e.selEnd);
}

describe('wrapSelection', () => {
  it('wraps the selection and keeps it selected', () => {
    expect(apply('make it bold', wrapSelection('make it bold', 8, 12, '**'))).toBe(
      'make it **[bold]**',
    );
  });
  it('with no selection puts both marks at the caret', () => {
    expect(apply('ab', wrapSelection('ab', 1, 1, '*'))).toBe('a*[]*b');
  });
  it('unwraps a selection that is already wrapped', () => {
    expect(apply('x **bold** y', wrapSelection('x **bold** y', 4, 8, '**'))).toBe('x [bold] y');
  });
});

describe('insertLink', () => {
  it('uses the selection as the label and selects the address', () => {
    expect(apply('see docs', insertLink('see docs', 4, 8))).toBe('see [docs]([https://])');
  });
  it('without a selection the label is "link"', () => {
    expect(apply('', insertLink('', 0, 0))).toBe('[link]([https://])');
  });
});

describe('continueList', () => {
  it('continues bullets, numbers and checklists', () => {
    expect(apply('- a', continueList('- a', 3, 3))).toBe('- a\n- []');
    expect(apply('  * a', continueList('  * a', 5, 5))).toBe('  * a\n  * []');
    expect(apply('9. a', continueList('9. a', 4, 4))).toBe('9. a\n10. []');
    expect(apply('1) a', continueList('1) a', 4, 4))).toBe('1) a\n2) []');
    expect(apply('- [x] done', continueList('- [x] done', 10, 10))).toBe('- [x] done\n- [ ] []');
  });
  it('splits an item when the caret is inside its text', () => {
    expect(apply('- ab', continueList('- ab', 3, 3))).toBe('- a\n- []b');
  });
  it('ends the list on an empty item', () => {
    expect(apply('- a\n- ', continueList('- a\n- ', 6, 6))).toBe('- a\n[]');
    expect(apply('- a\n- [ ] ', continueList('- a\n- [ ] ', 10, 10))).toBe('- a\n[]');
  });
  it('leaves Enter alone outside lists, with a selection, or inside the marker', () => {
    expect(continueList('plain', 5, 5)).toBeNull();
    expect(continueList('- a', 2, 3)).toBeNull();
    expect(continueList('- a', 1, 1)).toBeNull();
  });
});

describe('continueList, in a code block', () => {
  it('leaves Enter alone, also before the closing fence is typed', () => {
    expect(continueList('```\n- a', 7, 7)).toBeNull();
    expect(continueList('```\n- a\n```', 7, 7)).toBeNull();
    expect(apply('```\n```\n- a', continueList('```\n```\n- a', 11, 11))).toBe(
      '```\n```\n- a\n- []',
    );
  });
});

describe('toggleTask', () => {
  it('ticks and clears a box on the given line only', () => {
    expect(toggleTask('- [ ] a\n- [x] b', 0)).toBe('- [x] a\n- [x] b');
    expect(toggleTask('- [ ] a\n- [X] b', 1)).toBe('- [ ] a\n- [ ] b');
  });
  it('leaves other lines and out-of-range lines unchanged', () => {
    expect(toggleTask('plain\n- [ ] a', 0)).toBe('plain\n- [ ] a');
    expect(toggleTask('- [ ] a', 5)).toBe('- [ ] a');
  });
});

describe('toggleTask, nested', () => {
  it('ticks a nested checklist box', () => {
    expect(toggleTask('- a\n  - [ ] b', 1)).toBe('- a\n  - [x] b');
    expect(toggleTask('\t- [x] c', 0)).toBe('\t- [ ] c');
  });
});

describe('indentItems', () => {
  it('Tab nests the list line the caret is on, and the caret moves with it', () => {
    expect(apply('- a\n- b', indentItems('- a\n- b', 7, 7, false))).toBe('- a\n  - b[]');
  });
  it('Shift+Tab takes up to two spaces (or a tab) away', () => {
    expect(apply('- a\n    - b', indentItems('- a\n    - b', 11, 11, true))).toBe('- a\n  - b[]');
    expect(apply('\t- b', indentItems('\t- b', 4, 4, true))).toBe('- b[]');
  });
  it('indents every list line a selection touches, keeping the selection on them', () => {
    const v = '- a\n- b\ntext\n- c';
    expect(apply(v, indentItems(v, 4, v.length, false))).toBe('- a\n  [- b\ntext\n  - c]');
  });
  it('a caret inside the outdented spaces stays at the line start', () => {
    expect(apply('  - b', indentItems('  - b', 1, 1, true))).toBe('[]- b');
  });
  it('a selection ending just after a newline moves with the lines above it', () => {
    const v = '- a\n- b\nnext';
    expect(apply(v, indentItems(v, 0, 8, false))).toBe('  [- a\n  - b\n]next');
  });
  it('outside lists Tab does nothing here', () => {
    expect(indentItems('plain', 2, 2, false)).toBeNull();
  });
});

// Editing helpers for markdown descriptions: each takes the text and the
// selection and returns the change to make, so the card feature applies it to
// its textarea. Pure.

import { inCode } from './markdown';

/** A change to a text: replace `from..to` with `insert`, then select `selStart..selEnd` (positions in the new text). */
export interface TextEdit {
  from: number;
  to: number;
  insert: string;
  selStart: number;
  selEnd: number;
}

/**
 * Wraps the selection in `mark` (** for bold, * italic, ` code), or unwraps it
 * when it is already wrapped. With nothing selected, puts a pair of marks at
 * the caret with the caret between them.
 */
export function wrapSelection(value: string, start: number, end: number, mark: string): TextEdit {
  const n = mark.length;
  if (start >= n && value.slice(start - n, start) === mark && value.slice(end, end + n) === mark) {
    const inner = value.slice(start, end);
    return { from: start - n, to: end + n, insert: inner, selStart: start - n, selEnd: end - n };
  }
  const inner = value.slice(start, end);
  return {
    from: start,
    to: end,
    insert: mark + inner + mark,
    selStart: start + n,
    selEnd: end + n,
  };
}

/** Turns the selection into a [text](https://) link and selects the address to type over. */
export function insertLink(value: string, start: number, end: number): TextEdit {
  const label = value.slice(start, end) || 'link';
  const url = 'https://';
  const insert = `[${label}](${url})`;
  const at = start + label.length + 3;
  return { from: start, to: end, insert, selStart: at, selEnd: at + url.length };
}

const LIST_LINE = /^(\s*)([-*+]|(\d{1,9})([.)]))(\s+)(\[[ xX]\]\s+)?/;

/**
 * Enter on a list line: continues the list on the next line (the next number,
 * a fresh unticked box), or, on an empty item, ends the list by clearing its
 * marker. Returns null when the caret is not at the end part of a list line,
 * or is in a code block, so Enter does what it always does.
 */
export function continueList(value: string, start: number, end: number): TextEdit | null {
  if (start !== end) return null;
  const lineStart = value.lastIndexOf('\n', start - 1) + 1;
  let lineEnd = value.indexOf('\n', start);
  if (lineEnd === -1) lineEnd = value.length;
  const line = value.slice(lineStart, lineEnd);
  const m = LIST_LINE.exec(line);
  if (!m || start - lineStart < m[0].length) return null;
  const before = value.slice(0, lineStart).split('\n');
  if (inCode(value.split('\n'), before.length - 1)) return null;
  if (line.slice(m[0].length).trim() === '' && end === lineEnd) {
    return { from: lineStart, to: lineEnd, insert: '', selStart: lineStart, selEnd: lineStart };
  }
  const marker = m[3] ? String(Number(m[3]) + 1) + m[4] : m[2];
  const prefix = '\n' + m[1] + marker + m[5] + (m[6] ? '[ ] ' : '');
  const at = start + prefix.length;
  return { from: start, to: end, insert: prefix, selStart: at, selEnd: at };
}

/** The text with the checklist box on line `line` (counted from 0) ticked or cleared; unchanged if that line has none. */
export function toggleTask(src: string, line: number): string {
  const lines = src.split('\n');
  const l = lines[line];
  if (l === undefined) return src;
  const m = /^([ \t]*[-*+]\s+\[)([ xX])(\])/.exec(l);
  if (!m) return src;
  lines[line] = m[1] + (m[2] === ' ' ? 'x' : ' ') + m[3] + l.slice(m[0].length);
  return lines.join('\n');
}

const ITEM_LINE = /^[ \t]*(?:[-*+]|\d{1,9}[.)])\s/;

/**
 * Tab on list lines: indents every list line the selection touches by two
 * spaces (nesting it under the item above), or with `out` takes up to two
 * spaces (or a tab) away. Returns null when the selection touches no list
 * line, so Tab moves focus as it always does.
 */
export function indentItems(
  value: string,
  start: number,
  end: number,
  out: boolean,
): TextEdit | null {
  const from = value.lastIndexOf('\n', start - 1) + 1;
  let to = value.indexOf('\n', end > start && value[end - 1] === '\n' ? end - 1 : end);
  if (to === -1) to = value.length;
  const lines = value.slice(from, to).split('\n');
  if (!lines.some((l) => ITEM_LINE.test(l))) return null;
  let selStart = start,
    selEnd = end,
    at = from,
    shift = 0;
  // A caret on a line moves with the line's own change and every change
  // above it, but never to before the line's new start.
  const move = (p: number, l: string, d: number): number | null =>
    p >= at && p <= at + l.length ? Math.max(at + shift, p + shift + d) : null;
  const next = lines.map((l) => {
    let d = 0;
    let line = l;
    if (ITEM_LINE.test(l)) {
      if (!out) {
        line = '  ' + l;
        d = 2;
      } else {
        const cut = l.startsWith('\t') ? 1 : (/^ {1,2}/.exec(l) ?? [''])[0].length;
        line = l.slice(cut);
        d = -cut;
      }
    }
    selStart = move(start, l, d) ?? selStart;
    selEnd = move(end, l, d) ?? selEnd;
    shift += d;
    at += l.length + 1;
    return line;
  });
  // A selection ending past the last line (just after its newline) moves with all of them.
  if (end > to) selEnd = end + shift;
  return { from, to, insert: next.join('\n'), selStart, selEnd };
}

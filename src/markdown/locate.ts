// From a place in the formatted view back to the description's own text, so a
// click on the view can put the caret where it landed. Pure: the card feature
// passes the pieces of text the view shows (its text nodes, in order).
//
// The pieces appear in the source in the same order, with marks in between.
// Marks that hold readable text (a link's address, a language name) could be
// mistaken for a piece, so they are blanked before looking.
import { codeEnd, HR, TABLE_RULE } from './markdown';

const MARKER = /^[ \t]*(?:>|#{1,4}\s|(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\](?=\s|$))?)/;
const TARGET = /\]\([^\s()]+\)/g;
const blank = (s: string): string => '\0'.repeat(s.length);

/** The source with everything that is not shown, and could be mistaken for shown text, blanked. Same length. */
function shown(src: string): string {
  const lines = src.split('\n');
  const out = [...lines];
  for (let i = 0; i < lines.length; i++) {
    const end = codeEnd(lines, i);
    if (end !== -1) {
      out[i] = blank(lines[i]);
      out[end] = blank(lines[end]);
      i = end;
    } else if (HR.test(lines[i]) || (lines[i].includes('|') && TABLE_RULE.test(lines[i])))
      out[i] = blank(lines[i]);
    else out[i] = lines[i].replace(MARKER, blank).replace(TARGET, blank);
  }
  return out.join('\n');
}

/** Where each character of `run` is from `from` on, allowing marks in between (an escape's backslash); null if it isn't there. */
function spread(text: string, run: string, from: number): number[] | null {
  const at: number[] = [];
  let p = from;
  for (let k = 0; k < run.length; k++) {
    p = text.indexOf(run[k], p);
    if (p === -1) return null;
    at.push(p++);
  }
  return at;
}

/** The offset in `src` of character `at` of `runs[run]`; the end of `src` when it can't be found. */
export function sourceOffset(
  src: string,
  runs: readonly string[],
  run: number,
  at: number,
): number {
  const text = shown(src);
  let pos = 0;
  for (let i = 0; i <= run && i < runs.length; i++) {
    const r = runs[i];
    const start = text.indexOf(r, pos);
    if (start !== -1) {
      if (i === run) return start + at;
      pos = start + r.length;
      continue;
    }
    const each = spread(text, r, pos);
    if (!each) continue;
    if (i === run) return at ? each[at - 1] + 1 : each[0];
    pos = each[each.length - 1] + 1;
  }
  return src.length;
}

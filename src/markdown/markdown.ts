// The small markdown dialect of card descriptions: text in, a tree of blocks
// and inline spans out. Pure: the card feature turns the tree into elements
// with textContent, so nothing here ever becomes markup.
//
// Kept deliberately conservative, because descriptions written before this
// existed are plain text: a marker only counts when it is closed, an emphasis
// marker never opens inside a word (2*3*4 stays as typed), links need an
// http(s) address or a file's path, a code block needs its closing fence, and a
// single newline stays a line break.

export type MdInline =
  | { t: 'text'; v: string }
  | { t: 'code'; v: string }
  | { t: 'b' | 'i' | 's'; c: MdInline[] }
  | { t: 'a'; href: string; c: MdInline[] }
  /** A link to a file or a heading (`Foundation.md#terms`): the board has nothing to open, so only its label shows. */
  | { t: 'file'; path: string; c: MdInline[] }
  /** A card number as a link. Never parsed: only src/comments/refs.ts makes it. */
  | { t: 'card'; num: number };

export interface MdItem {
  c: MdInline[];
  /** A checklist item: whether it is ticked. Absent for a plain item. */
  task?: boolean;
  /** The item's line in the source, counted from 0 (for toggling a checklist box). */
  line: number;
  /** Lists nested under the item (indented below it). Absent when it has none. */
  sub?: MdList[];
}

export type MdList = { t: 'ul'; items: MdItem[] } | { t: 'ol'; start: number; items: MdItem[] };

export type MdAlign = 'left' | 'center' | 'right' | null;

export type MdBlock =
  | { t: 'p'; lines: MdInline[][] }
  | { t: 'quote'; lines: MdInline[][] }
  | { t: 'h'; level: 1 | 2 | 3 | 4; c: MdInline[] }
  /** A code block's text, exactly as typed. */
  | { t: 'pre'; v: string }
  | { t: 'hr' }
  | { t: 'table'; align: MdAlign[]; head: MdInline[][]; rows: MdInline[][][] }
  | MdList;

const ITEM = /^([ \t]*)(?:([-*+])|(\d{1,9})[.)])\s+(.*)$/;
const QUOTE = /^ {0,3}>\s?(.*)$/;
const HEADING = /^ {0,3}(#{1,4})\s+(.*?)(?:\s+#+)?$/;
const TASK = /^\[([ xX])\](?:\s+(.*))?$/;
/** A divider line. */
export const HR = /^ {0,3}-{3,}\s*$/;
const FENCE = /^([ \t]*)(`{3,})([^`]*)$/;
/** The line under a table's header. */
export const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const URL_AT = /^https?:\/\/[^\s<>]+/;
const WORD = /[\p{L}\p{N}]/u;

/** Indent width, a tab counting as four spaces. */
const width = (ws: string): number => [...ws].reduce((n, c) => n + (c === '\t' ? 4 : 1), 0);

/** A table row's cells: split on unescaped pipes, without the outer ones. */
function cells(line: string): string[] {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1);
  const out: string[] = [];
  let cur = '';
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '\\' && t[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (t[i] === '|') {
      out.push(cur.trim());
      cur = '';
    } else cur += t[i];
  }
  out.push(cur.trim());
  return out;
}

/** The line that closes the code block opening on line i, or -1: line i opens none, or nothing closes it. */
export function codeEnd(lines: readonly string[], i: number): number {
  const open = FENCE.exec(lines[i]);
  if (!open) return -1;
  for (let j = i + 1; j < lines.length; j++) {
    const m = FENCE.exec(lines[j]);
    if (m && !m[3].trim() && m[2].length >= open[2].length) return j;
  }
  return -1;
}

/** Whether line `line` is inside a code block, counting one that isn't closed yet (it is being typed). */
export function inCode(lines: readonly string[], line: number): boolean {
  for (let i = 0; i < line; i++) {
    if (!FENCE.test(lines[i])) continue;
    const end = codeEnd(lines, i);
    if (end === -1 || end >= line) return true;
    i = end;
  }
  return false;
}

/** Whether lines i and i+1 start a table: a row with a pipe, then a rule with as many columns. */
function tableAt(lines: string[], i: number): boolean {
  const head = lines[i],
    rule = lines[i + 1];
  return (
    head.includes('|') &&
    rule !== undefined &&
    rule.includes('|') &&
    TABLE_RULE.test(rule) &&
    cells(rule).length === cells(head).length
  );
}

/**
 * The description as blocks: headings (# to ####), paragraphs, quotes,
 * tables, code blocks, dividers, and bullet, numbered and checklist lists, nested by indenting an
 * item two or more spaces under the one above.
 */
export function parseMarkdown(src: string): MdBlock[] {
  const raw = src.split('\n');
  const lines = raw.map((l) => l.replace(/\s+$/, ''));
  const blocks: MdBlock[] = [];
  // The paragraph or quote that the next text line joins.
  let open: { t: 'p' | 'quote'; lines: MdInline[][] } | null = null;
  // The open lists, outermost first, each with the indent of its markers.
  let stack: { indent: number; list: MdList }[] = [];
  const close = (): void => {
    open = null;
    stack = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i];
    if (!text) {
      close();
      continue;
    }
    const end = codeEnd(lines, i);
    if (end !== -1) {
      close();
      // Code under an indented fence (in a list) loses the fence's indent.
      const lead = new RegExp(`^[ \\t]{0,${text.search(/\S/)}}`);
      const code = raw.slice(i + 1, end).map((l) => l.replace(lead, ''));
      blocks.push({ t: 'pre', v: code.join('\n') });
      i = end;
      continue;
    }
    if (HR.test(text)) {
      close();
      blocks.push({ t: 'hr' });
      continue;
    }
    const h = HEADING.exec(text);
    if (h) {
      close();
      blocks.push({ t: 'h', level: h[1].length as 1 | 2 | 3 | 4, c: parseInline(h[2]) });
      continue;
    }
    if (tableAt(lines, i)) {
      close();
      const n = cells(text).length;
      const fit = (row: string[]): MdInline[][] =>
        Array.from({ length: n }, (_, k) => parseInline(row[k] ?? ''));
      const align = cells(lines[i + 1]).map((c): MdAlign => {
        const l = c.startsWith(':'),
          r = c.endsWith(':');
        return l && r ? 'center' : r ? 'right' : l ? 'left' : null;
      });
      const rows: MdInline[][][] = [];
      i += 2;
      while (i < lines.length && lines[i] && lines[i].includes('|'))
        rows.push(fit(cells(lines[i++])));
      i--;
      blocks.push({ t: 'table', align, head: fit(cells(text)), rows });
      continue;
    }
    const m = ITEM.exec(text);
    const indent = m ? width(m[1]) : 0;
    // A top-level list starts at most three spaces in; deeper only under an item.
    if (m && (stack.length > 0 || indent <= 3)) {
      open = null;
      const kind = m[2] ? 'ul' : 'ol';
      const task = m[2] ? TASK.exec(m[4]) : null;
      const item: MdItem = task
        ? { c: parseInline(task[2] ?? ''), task: task[1] !== ' ', line: i }
        : { c: parseInline(m[4]), line: i };
      const fresh = (): MdList =>
        kind === 'ul'
          ? { t: 'ul', items: [item] }
          : { t: 'ol', start: Number(m[3]), items: [item] };
      for (;;) {
        const top = stack[stack.length - 1];
        if (!top) {
          const list = fresh();
          blocks.push(list);
          stack = [{ indent, list }];
          break;
        }
        if (indent >= top.indent + 2) {
          // Nested under the last item of the list above.
          const parent = top.list.items[top.list.items.length - 1];
          const list = fresh();
          (parent.sub ??= []).push(list);
          stack.push({ indent, list });
          break;
        }
        if (indent > top.indent - 2) {
          if (top.list.t === kind) top.list.items.push(item);
          else {
            // The other kind of list at the same level starts a sibling list.
            const list = fresh();
            const up = stack[stack.length - 2];
            if (up) up.list.items[up.list.items.length - 1].sub!.push(list);
            else blocks.push(list);
            stack[stack.length - 1] = { indent, list };
          }
          break;
        }
        stack.pop();
      }
      continue;
    }
    stack = [];
    const q = QUOTE.exec(text);
    const kind = q ? 'quote' : 'p';
    const body = parseInline(q ? q[1] : text);
    if (open && open.t === kind) open.lines.push(body);
    else {
      const block: MdBlock = q ? { t: 'quote', lines: [body] } : { t: 'p', lines: [body] };
      blocks.push(block);
      open = block;
    }
  }
  return blocks;
}

const isSpace = (ch: string | undefined): boolean => ch === undefined || /\s/.test(ch);
const isWord = (ch: string | undefined): boolean => ch !== undefined && WORD.test(ch);

/** Where the closing `mark` of a span opened at `from` is, or -1. */
function closer(s: string, mark: string, from: number, wordy: boolean): number {
  for (let j = s.indexOf(mark, from); j !== -1; j = s.indexOf(mark, j + 1)) {
    if (j === from || isSpace(s[j - 1]) || s[j - 1] === '\\') continue;
    // A single * or _ next to another one is part of a ** pair, not this span's end.
    if (mark.length === 1 && (s[j - 1] === mark || s[j + 1] === mark)) continue;
    if (wordy && isWord(s[j + mark.length])) continue;
    return j;
  }
  return -1;
}

/** Inline spans: `code`, **bold**, *italic* or _italic_, ~~strike~~, [text](https://…), [text](file.md), bare https:// links, \-escapes. */
export function parseInline(s: string): MdInline[] {
  const out: MdInline[] = [];
  let text = '';
  const flush = (): void => {
    if (text) out.push({ t: 'text', v: text });
    text = '';
  };
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\\' && i + 1 < s.length && /[\\`*_~[\]()>#+\-.!]/.test(s[i + 1])) {
      text += s[i + 1];
      i += 2;
      continue;
    }
    if (ch === '`') {
      const j = s.indexOf('`', i + 1);
      if (j > i + 1) {
        flush();
        out.push({ t: 'code', v: s.slice(i + 1, j) });
        i = j + 1;
        continue;
      }
    }
    const pair = s.startsWith('**', i) ? '**' : s.startsWith('~~', i) ? '~~' : null;
    const mark = pair ?? (ch === '*' || ch === '_' ? ch : null);
    // An opener sits at a word's start and is followed by text, not a space.
    if (mark && !isWord(s[i - 1]) && !isSpace(s[i + mark.length])) {
      const j = closer(s, mark, i + mark.length, mark.length === 1);
      if (j !== -1) {
        flush();
        const t = mark === '**' ? 'b' : mark === '~~' ? 's' : 'i';
        out.push({ t, c: parseInline(s.slice(i + mark.length, j)) });
        i = j + mark.length;
        continue;
      }
    }
    if (ch === '[') {
      const m = /^\[([^\]]+)\]\((https?:\/\/[^\s()]+)\)/.exec(s.slice(i));
      if (m) {
        flush();
        out.push({ t: 'a', href: m[2], c: parseInline(m[1]) });
        i += m[0].length;
        continue;
      }
      // A path has a dot, slash or # in it and no scheme; after a word it is code: f[i](a.b).
      const f = /^\[([^\]]+)\]\((?![a-z][a-z\d+.-]*:)([^\s()]*[./#][^\s()]*)\)/i.exec(s.slice(i));
      if (f && !isWord(s[i - 1])) {
        flush();
        out.push({ t: 'file', path: f[2], c: parseInline(f[1]) });
        i += f[0].length;
        continue;
      }
    }
    if ((ch === 'h' || ch === 'H') && !isWord(s[i - 1])) {
      const m = URL_AT.exec(s.slice(i));
      if (m) {
        // Trailing punctuation belongs to the sentence, not the address.
        const url = m[0].replace(/[.,;:!?'"]+$/, '').replace(/\)+$/, (p) => {
          const opens = (m[0].match(/\(/g) ?? []).length;
          return opens ? p.slice(0, opens) : '';
        });
        flush();
        out.push({ t: 'a', href: url, c: [{ t: 'text', v: url }] });
        i += url.length;
        continue;
      }
    }
    text += ch;
    i++;
  }
  flush();
  return out;
}

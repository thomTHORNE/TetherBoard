// The small markdown dialect of card descriptions: text in, a tree of blocks
// and inline spans out. Pure: the card feature turns the tree into elements
// with textContent, so nothing here ever becomes markup.
//
// Kept deliberately conservative, because descriptions written before this
// existed are plain text: a marker only counts when it is closed, an emphasis
// marker never opens inside a word (2*3*4 stays as typed), links need an
// http(s) address, and a single newline stays a line break.

export type MdInline =
  | { t: 'text'; v: string }
  | { t: 'code'; v: string }
  | { t: 'b' | 'i' | 's'; c: MdInline[] }
  | { t: 'a'; href: string; c: MdInline[] };

export interface MdItem {
  c: MdInline[];
  /** A checklist item: whether it is ticked. Absent for a plain item. */
  task?: boolean;
  /** The item's line in the source, counted from 0 (for toggling a checklist box). */
  line: number;
}

export type MdBlock =
  | { t: 'p'; lines: MdInline[][] }
  | { t: 'quote'; lines: MdInline[][] }
  | { t: 'ul'; items: MdItem[] }
  | { t: 'ol'; start: number; items: MdItem[] };

const BULLET = /^ {0,3}[-*+]\s+(.*)$/;
const NUMBER = /^ {0,3}(\d{1,9})[.)]\s+(.*)$/;
const QUOTE = /^ {0,3}>\s?(.*)$/;
const TASK = /^\[([ xX])\](?:\s+(.*))?$/;
const URL_AT = /^https?:\/\/[^\s<>]+/;
const WORD = /[\p{L}\p{N}]/u;

/** The description as blocks: paragraphs, quotes, bullet, numbered and checklist items. */
export function parseMarkdown(src: string): MdBlock[] {
  const blocks: MdBlock[] = [];
  let open: MdBlock | null = null;
  src.split('\n').forEach((raw, line) => {
    const text = raw.replace(/\s+$/, '');
    if (!text) {
      open = null;
      return;
    }
    const b = BULLET.exec(text),
      n = b ? null : NUMBER.exec(text),
      q = b || n ? null : QUOTE.exec(text);
    if (b || n) {
      const body = b ? b[1] : n![2];
      const task = b ? TASK.exec(body) : null;
      const item: MdItem = task
        ? { c: parseInline(task[2] ?? ''), task: task[1] !== ' ', line }
        : { c: parseInline(body), line };
      const kind = b ? 'ul' : 'ol';
      if (open && open.t === kind) open.items.push(item);
      else {
        open = b ? { t: 'ul', items: [item] } : { t: 'ol', start: Number(n![1]), items: [item] };
        blocks.push(open);
      }
      return;
    }
    const kind = q ? 'quote' : 'p';
    const body = parseInline(q ? q[1] : text);
    if (open && open.t === kind) open.lines.push(body);
    else {
      const block: MdBlock = q ? { t: 'quote', lines: [body] } : { t: 'p', lines: [body] };
      blocks.push(block);
      open = block;
    }
  });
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

/** Inline spans: `code`, **bold**, *italic* or _italic_, ~~strike~~, [text](https://…), bare https:// links, \-escapes. */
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

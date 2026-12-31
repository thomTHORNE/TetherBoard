// The formatted view of a card description: builds the elements for the
// blocks src/markdown/markdown.ts parsed. Every piece of the user's text goes
// in as a text node, so a description never becomes markup.
import type { MdBlock, MdInline, MdItem, MdList } from '../../markdown/markdown';

// The card checkbox's tick (cards' createCardEl); fixed markup, no user text.
const TICK = '<svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7"/></svg>';

function inline(parent: Node, spans: MdInline[]): void {
  spans.forEach((s) => {
    if (s.t === 'text') parent.appendChild(document.createTextNode(s.v));
    else if (s.t === 'code') {
      const c = document.createElement('code');
      c.textContent = s.v;
      parent.appendChild(c);
    } else if (s.t === 'a') {
      // The parser only makes http(s) links; anything else stays text all the same.
      if (!/^https?:\/\//i.test(s.href)) {
        inline(parent, s.c);
        return;
      }
      const a = document.createElement('a');
      a.href = s.href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.title = s.href;
      inline(a, s.c);
      parent.appendChild(a);
    } else if (s.t === 'file') {
      const f = document.createElement('span');
      f.className = 'md-file';
      f.title = s.path;
      inline(f, s.c);
      parent.appendChild(f);
    } else if (s.t === 'card') {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'card-ref';
      b.dataset.num = String(s.num);
      b.textContent = '#' + s.num;
      b.title = 'Go to card #' + s.num;
      parent.appendChild(b);
    } else {
      const e = document.createElement(s.t === 'b' ? 'strong' : s.t === 'i' ? 'em' : 's');
      inline(e, s.c);
      parent.appendChild(e);
    }
  });
}

function lines(parent: HTMLElement, ls: MdInline[][]): HTMLElement {
  ls.forEach((l, i) => {
    if (i) parent.appendChild(document.createElement('br'));
    inline(parent, l);
  });
  return parent;
}

function item(it: MdItem, readOnly: boolean): HTMLLIElement {
  const li = document.createElement('li');
  const subs = (it.sub ?? []).map((l) => list(l, readOnly));
  if (it.task === undefined) {
    inline(li, it.c);
    li.append(...subs);
    return li;
  }
  li.className = 'md-task-item' + (it.task ? ' done' : '');
  const box = document.createElement('button');
  box.type = 'button';
  box.className = 'md-task';
  box.setAttribute('role', 'checkbox');
  box.setAttribute('aria-checked', String(it.task));
  box.setAttribute('aria-label', it.task ? 'Untick item' : 'Tick item');
  box.dataset.line = String(it.line);
  box.disabled = readOnly;
  box.innerHTML = TICK;
  const span = document.createElement('span');
  inline(span, it.c);
  // The box and its text sit on one row; nested lists go below it.
  const row = document.createElement('div');
  row.className = 'md-task-row';
  row.append(box, span);
  li.append(row, ...subs);
  return li;
}

function list(l: MdList, readOnly: boolean): HTMLElement {
  const el = document.createElement(l.t);
  if (l.t === 'ol' && l.start !== 1) (el as HTMLOListElement).start = l.start;
  if (l.items.some((i) => i.task !== undefined)) el.className = 'md-tasks';
  l.items.forEach((i) => el.appendChild(item(i, readOnly)));
  return el;
}

// A column is at least as wide as its longest cell up to this many characters,
// so a table that doesn't fit scrolls instead of squeezing its columns.
const COL_MIN = 20;

function table(b: Extract<MdBlock, { t: 'table' }>): HTMLElement {
  const t = document.createElement('table');
  const row = (cs: MdInline[][], tag: 'th' | 'td'): HTMLTableRowElement => {
    const tr = document.createElement('tr');
    cs.forEach((c, k) => {
      const cell = document.createElement(tag);
      const a = b.align[k];
      if (a) cell.style.textAlign = a;
      inline(cell, c);
      tr.appendChild(cell);
    });
    return tr;
  };
  const head = document.createElement('thead');
  head.appendChild(row(b.head, 'th'));
  t.appendChild(head);
  if (b.rows.length) {
    const body = document.createElement('tbody');
    b.rows.forEach((r) => body.appendChild(row(r, 'td')));
    t.appendChild(body);
  }
  [...t.rows[0].cells].forEach((th, k) => {
    const longest = Math.max(...[...t.rows].map((r) => (r.cells[k].textContent ?? '').length));
    th.style.minWidth = Math.min(longest, COL_MIN) + 'ch';
  });
  // A table wider than the card or comment scrolls inside it.
  const wrap = document.createElement('div');
  wrap.className = 'md-wide';
  wrap.appendChild(t);
  return wrap;
}

/** Replaces the view's content with the blocks; checklist boxes are disabled when read-only. */
export function renderMarkdown(box: HTMLElement, blocks: MdBlock[], readOnly: boolean): void {
  box.replaceChildren(
    ...blocks.map((b) => {
      if (b.t === 'p' || b.t === 'quote')
        return lines(document.createElement(b.t === 'p' ? 'p' : 'blockquote'), b.lines);
      if (b.t === 'h') {
        // Headings are compact card headings, not page headings: h4-h6 keep
        // them out of the page's outline (there is no h7 for the fourth).
        const h = document.createElement(`h${Math.min(b.level + 3, 6)}`);
        h.className = 'md-h' + b.level;
        inline(h, b.c);
        return h;
      }
      if (b.t === 'table') return table(b);
      if (b.t === 'pre') {
        const pre = document.createElement('pre');
        pre.className = 'md-wide';
        pre.textContent = b.v;
        return pre;
      }
      if (b.t === 'hr') return document.createElement('hr');
      return list(b, readOnly);
    }),
  );
}

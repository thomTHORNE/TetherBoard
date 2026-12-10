// The formatted view of a card description: builds the elements for the
// blocks src/markdown/markdown.ts parsed. Every piece of the user's text goes
// in as a text node, so a description never becomes markup.
import type { MdBlock, MdInline, MdItem } from '../../markdown/markdown';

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
  if (it.task === undefined) {
    inline(li, it.c);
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
  li.append(box, span);
  return li;
}

/** Replaces the view's content with the blocks; checklist boxes are disabled when read-only. */
export function renderMarkdown(box: HTMLElement, blocks: MdBlock[], readOnly: boolean): void {
  box.replaceChildren(
    ...blocks.map((b) => {
      if (b.t === 'p' || b.t === 'quote')
        return lines(document.createElement(b.t === 'p' ? 'p' : 'blockquote'), b.lines);
      const list = document.createElement(b.t);
      if (b.t === 'ol' && b.start !== 1) (list as HTMLOListElement).start = b.start;
      if (b.items.some((i) => i.task !== undefined)) list.className = 'md-tasks';
      b.items.forEach((i) => list.appendChild(item(i, readOnly)));
      return list;
    }),
  );
}

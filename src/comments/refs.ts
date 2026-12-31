// Card numbers in comments (docs/proposals/card-comments.md section 2): `#14`
// becomes a link when a card on the board has that number. Pure: takes the
// blocks src/markdown/markdown.ts parsed and returns new ones. Descriptions
// don't use it, so their numbers stay text.
import type { MdBlock, MdInline, MdList } from '../markdown/markdown';

// Not inside a word, an address or another number: `a#1`, `/#1` and `##1` stay text.
const REF = /(?<![\p{L}\p{N}_#&/])#(\d{1,9})(?![\p{L}\p{N}_])/gu;

function split(v: string, nums: ReadonlySet<number>): MdInline[] {
  const out: MdInline[] = [];
  let from = 0;
  for (const m of v.matchAll(REF)) {
    const num = Number(m[1]);
    // `#014` is not how a card is called.
    if (!nums.has(num) || String(num) !== m[1]) continue;
    if (m.index > from) out.push({ t: 'text', v: v.slice(from, m.index) });
    out.push({ t: 'card', num });
    from = m.index + m[0].length;
  }
  if (from < v.length) out.push({ t: 'text', v: v.slice(from) });
  return out;
}

/** `blocks` with the numbers in `nums` as card links, except in code and inside another link. */
export function linkCards(blocks: readonly MdBlock[], nums: ReadonlySet<number>): MdBlock[] {
  const spans = (c: MdInline[]): MdInline[] =>
    c.flatMap((s): MdInline[] => {
      if (s.t === 'text') return split(s.v, nums);
      if (s.t === 'b' || s.t === 'i' || s.t === 's') return [{ ...s, c: spans(s.c) }];
      return [s];
    });
  const list = (l: MdList): MdList => ({
    ...l,
    items: l.items.map((i) => ({
      ...i,
      c: spans(i.c),
      ...(i.sub ? { sub: i.sub.map(list) } : {}),
    })),
  });
  return blocks.map((b): MdBlock => {
    if (b.t === 'p' || b.t === 'quote') return { ...b, lines: b.lines.map(spans) };
    if (b.t === 'h') return { ...b, c: spans(b.c) };
    if (b.t === 'table')
      return { ...b, head: b.head.map(spans), rows: b.rows.map((r) => r.map(spans)) };
    if (b.t === 'pre' || b.t === 'hr') return b;
    return list(b);
  });
}

// Embeds docs/claude-guide.md in dist/index.html as an inert block, so Claude
// can read the feature guide from the built page as well as from the repo.
// Shared by vite.config.ts (build), tests/build/check-dist.mjs and the unit test.

export const GUIDE_ID = 'claude-guide';
/** Repo-relative path of the guide's only source. */
export const GUIDE_SOURCE = 'docs/claude-guide.md';
const TYPE = 'text/markdown';
const TITLE_END = '</title>\n';

/**
 * The block for one guide. Throws if the text holds `</script`, which would end
 * the block early: failing keeps the embedded text byte-identical to the source.
 * @param {string} markdown
 */
export function guideBlock(markdown) {
  if (/<\/script/i.test(markdown)) {
    throw new Error(`${GUIDE_SOURCE} must not contain "</script" (any case)`);
  }
  return `<script type="${TYPE}" id="${GUIDE_ID}">\n${markdown}</script>\n`;
}

/**
 * The page with the guide's block right after its one `</title>` line.
 * @param {string} html
 * @param {string} markdown
 */
export function injectGuide(html, markdown) {
  const at = html.indexOf(TITLE_END);
  if (at < 0 || html.indexOf(TITLE_END, at + 1) >= 0) {
    throw new Error('claude-guide: expected exactly one "</title>" line in index.html');
  }
  const end = at + TITLE_END.length;
  return html.slice(0, end) + guideBlock(markdown) + html.slice(end);
}

/**
 * Every `<script … id="claude-guide">` block: its type, its text (without the
 * newline the block adds after the opening tag) and whether it sits right
 * after the title.
 * @param {string} html
 * @returns {{ type: string, text: string, afterTitle: boolean }[]}
 */
export function guideBlocks(html) {
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  const out = [];
  for (const m of html.matchAll(re)) {
    const attrs = m[1] ?? '';
    if (!new RegExp(`\\bid=["']?${GUIDE_ID}(?=["'\\s]|$)`).test(attrs)) continue;
    const type = /\btype=["']?([^"'\s>]+)/i.exec(attrs)?.[1] ?? '';
    const body = m[2] ?? '';
    out.push({
      type,
      text: body.startsWith('\n') ? body.slice(1) : body,
      afterTitle: html.slice(0, m.index).endsWith(TITLE_END),
    });
  }
  return out;
}

// Embeds the Claude guide and the board data contract in dist/index.html as
// inert blocks, so a Claude session that has only the page (not the repo) can
// read both. Shared by vite.config.ts (build), tests/build/check-dist.mjs and
// the unit test.

/** The documents, in page order; each block's id is behaviour (CLAUDE.md). */
export const EMBEDDED_DOCS = [
  { id: 'claude-guide', source: 'docs/claude-guide.md' },
  { id: 'claude-board-format', source: 'docs/board-format.md' },
];
const TYPE = 'text/markdown';
const TITLE_END = '</title>\n';
const COMMIT = /^(?:[0-9a-f]{7}|unknown)$/;

/**
 * The block for one document. Throws if the text holds `</script`, which would
 * end the block early: failing keeps the embedded text byte-identical to the source.
 * @param {{ id: string, source: string }} doc
 * @param {string} markdown
 * @param {string} commit
 */
export function docBlock(doc, markdown, commit) {
  if (/<\/script/i.test(markdown)) {
    throw new Error(`${doc.source} must not contain "</script" (any case)`);
  }
  return `<script type="${TYPE}" id="${doc.id}" data-commit="${commit}">\n${markdown}</script>\n`;
}

/**
 * The page with every document's block, in order, right after its one `</title>` line.
 * @param {string} html
 * @param {string[]} texts one per EMBEDDED_DOCS entry
 * @param {string} commit
 */
export function injectDocs(html, texts, commit) {
  if (texts.length !== EMBEDDED_DOCS.length) {
    throw new Error(`embed-docs: expected ${EMBEDDED_DOCS.length} documents, got ${texts.length}`);
  }
  const at = html.indexOf(TITLE_END);
  if (at < 0 || html.indexOf(TITLE_END, at + 1) >= 0) {
    throw new Error('embed-docs: expected exactly one "</title>" line in index.html');
  }
  const end = at + TITLE_END.length;
  const blocks = EMBEDDED_DOCS.map((d, i) => docBlock(d, texts[i] ?? '', commit)).join('');
  return html.slice(0, end) + blocks + html.slice(end);
}

/**
 * Every block whose id is one of EMBEDDED_DOCS, in page order, with its type,
 * commit and text (without the newline the block adds after the opening tag).
 * @param {string} html
 * @returns {{ id: string, type: string, commit: string, text: string }[]}
 */
export function embeddedBlocks(html) {
  const ids = new Set(EMBEDDED_DOCS.map((d) => d.id));
  const out = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = m[1] ?? '';
    const attr = (name) => new RegExp(`\\b${name}=["']?([^"'\\s>]*)`, 'i').exec(attrs)?.[1] ?? '';
    const id = attr('id');
    if (!ids.has(id)) continue;
    const body = m[2] ?? '';
    out.push({
      id,
      type: attr('type'),
      commit: attr('data-commit'),
      text: body.startsWith('\n') ? body.slice(1) : body,
    });
  }
  return out;
}

/**
 * The short commit the page is built from: GitHub Actions' GITHUB_SHA (its
 * container has no git), else `git rev-parse`, else "unknown".
 * @param {Record<string, string | undefined>} env
 * @param {() => string} git runs `git rev-parse --short=7 HEAD`
 */
export function buildCommit(env, git) {
  const fromEnv = (env.GITHUB_SHA ?? '').slice(0, 7);
  if (COMMIT.test(fromEnv)) return fromEnv;
  try {
    const sha = git().trim();
    return COMMIT.test(sha) ? sha : 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Failures for a built page: exactly one block per document, all together
 * right after <title> in EMBEDDED_DOCS order, text/markdown, one valid commit,
 * text equal to the source byte for byte.
 * @param {string} html
 * @param {string[]} sources one per EMBEDDED_DOCS entry
 * @returns {string[]}
 */
export function checkEmbedded(html, sources) {
  const blocks = embeddedBlocks(html);
  const failures = [];
  for (const d of EMBEDDED_DOCS) {
    const n = blocks.filter((b) => b.id === d.id).length;
    if (n !== 1) failures.push(`expected one #${d.id} block, found ${n}`);
  }
  if (failures.length) return failures;
  blocks.forEach((b, i) => {
    const d = EMBEDDED_DOCS[i];
    if (b.id !== d.id) failures.push(`#${b.id} is out of order (expected #${d.id})`);
    if (b.type !== TYPE) failures.push(`#${b.id} has type "${b.type}", not ${TYPE}`);
    if (!COMMIT.test(b.commit)) failures.push(`#${b.id} has data-commit "${b.commit}"`);
    if (b.commit !== blocks[0].commit) failures.push(`#${b.id} names another commit`);
    if (b.text !== sources[i]) failures.push(`#${b.id} differs from ${d.source}`);
  });
  if (failures.length) return failures;
  const expected = EMBEDDED_DOCS.map((d, i) => docBlock(d, sources[i], blocks[0].commit)).join('');
  if (!html.includes(TITLE_END + expected)) {
    failures.push('the embedded blocks are not together right after <title>');
  }
  return failures;
}

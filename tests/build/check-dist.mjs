#!/usr/bin/env node
// `npm run check:dist`: the build must be one self-contained file within budget
// (CLAUDE.md → Hard requirements and Checks). Run after `npm run build`.
// Usage: node tests/build/check-dist.mjs [dist-dir]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findExternalUrls } from './external-urls.mjs';
import { GUIDE_SOURCE, guideBlocks } from '../../scripts/claude-guide.mjs';

// A fixed budget (user decision): first 115% of v1's 176,357 bytes
// (202,810), raised to 215,000 with the markdown descriptions, when the build
// also became minified. Keep in sync with CLAUDE.md.
export const SIZE_BUDGET = 215_000;
const ENTRY = 'index.html';

/** Every file under dir, recursively, as paths relative to dir. */
function listFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    return e.isDirectory() ? listFiles(full).map((f) => join(e.name, f)) : [relative(dir, full)];
  });
}

/**
 * @param {string} dist directory to check
 * @param {number} [budget] maximum size of index.html in bytes
 * @returns {{ failures: string[], size?: number }}
 */
export function checkDist(dist, budget = SIZE_BUDGET) {
  const failures = [];
  let files;
  try {
    if (!statSync(dist).isDirectory()) throw new Error('not a directory');
    files = listFiles(dist);
  } catch {
    return { failures: [`${dist} does not exist; run \`npm run build\` first`] };
  }
  if (files.length !== 1 || files[0] !== ENTRY) {
    failures.push(
      `dist/ must contain exactly one file, ${ENTRY}; found ${files.length}: ${files.join(', ')}`,
    );
  }
  if (!files.includes(ENTRY)) return { failures };

  const path = join(dist, ENTRY);
  const size = statSync(path).size;
  if (size > budget) failures.push(`${ENTRY} is ${size} bytes, over the ${budget}-byte budget`);
  for (const { label, url, line } of findExternalUrls(readFileSync(path, 'utf8'))) {
    failures.push(`external URL in ${label} at line ${line}: ${url.slice(0, 120)}`);
  }
  return { failures, size };
}

/**
 * The page must hold the Claude guide exactly once, right after <title>, as an
 * inert text/markdown block whose text is the source file byte for byte.
 * @param {string} html the built page
 * @param {string} source the text of docs/claude-guide.md
 * @returns {string[]} failures
 */
export function checkGuide(html, source) {
  const blocks = guideBlocks(html);
  if (blocks.length !== 1) return [`expected one #claude-guide block, found ${blocks.length}`];
  const [b] = blocks;
  const failures = [];
  if (b.type !== 'text/markdown')
    failures.push(`#claude-guide has type "${b.type}", not text/markdown`);
  if (!b.afterTitle) failures.push('#claude-guide is not right after <title>');
  if (b.text !== source) failures.push(`#claude-guide differs from ${GUIDE_SOURCE}`);
  return failures;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const dist = resolve(process.argv[2] ?? join(root, 'dist'));
  const { failures, size } = checkDist(dist);
  if (size !== undefined) {
    const html = readFileSync(join(dist, ENTRY), 'utf8');
    failures.push(...checkGuide(html, readFileSync(join(root, GUIDE_SOURCE), 'utf8')));
  }
  if (failures.length) {
    console.error('check:dist failed:');
    failures.forEach((f) => console.error('  ' + f));
    process.exit(1);
  }
  console.log(`check:dist: ${ENTRY} OK (${size} bytes, budget ${SIZE_BUDGET})`);
}

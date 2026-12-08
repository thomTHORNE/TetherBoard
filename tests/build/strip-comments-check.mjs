#!/usr/bin/env node
// Proves that stripping comments from the build output changes nothing else.
// Builds twice in memory: once with comments kept (TETHER_KEEP_COMMENTS=1,
// which vite.config.ts only honours with TETHER_COMMENT_CHECK=1), once as
// shipped. Then:
// - dist/index.html is byte-identical to the stripped build, which ties the
//   proof to the file that ships (and catches a leaked comment switch);
// - the inline script has the same token stream as the comment-keeping build
//   (TypeScript parser: kind and text of every token, trivia ignored) and has
//   no comments;
// - the inline stylesheet is the same after removing comments from the kept
//   one and normalising whitespace, and has no comments;
// - the HTML outside <script> and <style> is byte-identical.
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { build } from 'vite';

const SCRIPT = /(<script\b[^>]*>)([\s\S]*?)(<\/script>)/g;
const STYLE = /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/g;

async function buildHtml(keepComments) {
  process.env.TETHER_COMMENT_CHECK = '1';
  process.env.TETHER_KEEP_COMMENTS = keepComments ? '1' : '0';
  const result = await build({
    logLevel: 'silent',
    build: { write: false, emptyOutDir: false },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output);
  if (outputs.length !== 1 || outputs[0].fileName !== 'index.html')
    throw new Error(`expected exactly index.html, got ${outputs.map((o) => o.fileName)}`);
  return String(outputs[0].source);
}

const pieces = (html, re) => [...html.matchAll(re)].map((m) => m[2]);
const outside = (html) => html.replace(SCRIPT, '$1$3').replace(STYLE, '$1$3');

// Kind and text of every token, plus the number of comments before them.
const tokensOf = (code) => {
  const sf = ts.createSourceFile(
    'inline.js',
    code,
    ts.ScriptTarget.ESNext,
    false,
    ts.ScriptKind.JS,
  );
  const tokens = [];
  let comments = 0;
  const visit = (node) => {
    const children = node.getChildren(sf).filter((c) => !ts.isJSDoc(c));
    if (children.length === 0) {
      comments += (ts.getLeadingCommentRanges(code, node.pos) ?? []).length;
      tokens.push(`${node.kind}:${node.getText(sf)}`);
    }
    children.forEach(visit);
  };
  visit(sf);
  return { tokens: tokens.join('\n'), comments };
};
const squash = (css) => css.replace(/\s+/g, ' ').trim();

const failures = [];
const kept = await buildHtml(true);
const stripped = await buildHtml(false);

if (readFileSync(new URL('../../dist/index.html', import.meta.url), 'utf8') !== stripped)
  failures.push('dist/index.html is not byte-identical to the stripped build (run npm run build)');

if (outside(kept) !== outside(stripped)) failures.push('HTML outside script/style differs');

const [keptJs, strippedJs] = [kept, stripped].map((h) => pieces(h, SCRIPT));
if (keptJs.length !== 1 || strippedJs.length !== 1) failures.push('expected exactly one script');
else {
  const a = tokensOf(keptJs[0]);
  const b = tokensOf(strippedJs[0]);
  if (a.tokens !== b.tokens) failures.push('script tokens differ');
  if (b.comments) failures.push(`${b.comments} comment(s) left in the script`);
  if (!a.comments) failures.push('the comment-keeping build has no comments: check is vacuous');
}

const [keptCss, strippedCss] = [kept, stripped].map((h) => pieces(h, STYLE));
if (keptCss.length !== 1 || strippedCss.length !== 1) failures.push('expected exactly one style');
else {
  if (squash(keptCss[0].replace(/\/\*[\s\S]*?\*\//g, '')) !== squash(strippedCss[0]))
    failures.push('stylesheet differs');
  if (strippedCss[0].includes('/*')) failures.push('comment left in the stylesheet');
}

if (failures.length) {
  console.error('strip-comments check failed:');
  failures.forEach((f) => console.error('  ' + f));
  process.exit(1);
}
console.log(
  `strip-comments check: OK (${Buffer.byteLength(kept)} -> ${Buffer.byteLength(stripped)} bytes, same script tokens, same stylesheet, same markup)`,
);

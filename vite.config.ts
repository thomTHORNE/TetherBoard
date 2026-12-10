import { defineConfig, type Plugin } from 'vite';
import ts from 'typescript';
import { viteSingleFile } from 'vite-plugin-singlefile';

// index.html has no <head>/<body> tags (v1 has none, and adding a doctype or
// tags would change the parsed document), so Vite injects the built tags at
// the very top, ahead of <meta charset>. Put them back where v1 had them: the
// stylesheet right after the head elements, the script as the last element of
// <body>. This keeps <meta charset> within the first 1024 bytes. Build only:
// the dev server serves index.html as written.
function v1TagPlacement(): Plugin {
  const styleTag = /<link rel="stylesheet"[^>]*>\n?/g;
  const scriptTag = /<script type="module"[^>]*><\/script>\n?/g;
  const anyScript = /<script\b/g;
  const headEnd = /<link rel="icon"[^>]*>\n/g;
  const only = (html: string, re: RegExp, what: string): string => {
    const found = html.match(re) ?? [];
    if (found.length !== 1) {
      throw new Error(`v1-tag-placement: expected exactly one ${what}, found ${found.length}`);
    }
    return found[0];
  };
  return {
    name: 'tether:v1-tag-placement',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const style = only(html, styleTag, 'stylesheet link');
        const script = only(html, scriptTag, 'module script');
        only(html, anyScript, 'script of any kind');
        const icon = only(html, headEnd, 'icon link');
        const rest = html.replace(style, '').replace(script, '');
        // Same bytes as v1 around the moved tags: "icon>\n<style>…</style>\n\n<div"
        // and "</div>\n\n<script>…</script>\n".
        return (
          rest.replace(icon, () => icon + style.trimEnd()).trimEnd() +
          '\n\n' +
          script.trimEnd() +
          '\n'
        );
      },
    },
  };
}

// Drop `start..end` ranges from `code`. A comment that was alone on its line
// takes the whole line with it, so no blank or indent-only lines are left.
function cutRanges(code: string, ranges: Array<[number, number]>): string {
  let out = '';
  let at = 0;
  for (const [start, end] of ranges) {
    let from = start;
    let to = end;
    const lineStart = code.lastIndexOf('\n', start - 1) + 1;
    const lineEnd = code.indexOf('\n', end);
    const after = lineEnd === -1 ? code.length : lineEnd;
    if (
      lineStart >= at &&
      code.slice(lineStart, start).trim() === '' &&
      code.slice(end, after).trim() === ''
    ) {
      from = lineStart;
      to = lineEnd === -1 ? after : lineEnd + 1;
    }
    out += code.slice(at, from);
    at = to;
  }
  return out + code.slice(at);
}

// Comment ranges of a script. TypeScript's parser tokenizes strings,
// templates and regex literals properly; every comment is leading trivia of
// the token after it (the end-of-file token included).
function jsCommentRanges(code: string): Array<[number, number]> {
  const sf = ts.createSourceFile('chunk.js', code, ts.ScriptTarget.ESNext, false, ts.ScriptKind.JS);
  const found = new Map<number, number>();
  const visit = (node: ts.Node): void => {
    const children = node.getChildren(sf).filter((c) => !ts.isJSDoc(c));
    if (children.length === 0) {
      for (const r of ts.getLeadingCommentRanges(code, node.pos) ?? []) found.set(r.pos, r.end);
    }
    children.forEach(visit);
  };
  visit(sf);
  return [...found].sort((a, b) => a[0] - b[0]);
}

// Comment ranges of a stylesheet. Skips quoted strings; CSS has no regex or
// template literals, and `//` is not a comment there.
function cssCommentRanges(css: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let i = 0;
  while (i < css.length) {
    const c = css[i];
    if (c === 'u' && css.startsWith('url(', i) && !/^\s*["']/.test(css.slice(i + 4, i + 20))) {
      // Unquoted url(): `/*` inside is part of the URL, not a comment.
      const close = css.indexOf(')', i);
      i = close === -1 ? css.length : close + 1;
    } else if (c === '"' || c === "'") {
      i++;
      while (i < css.length && css[i] !== c && css[i] !== '\n') i += css[i] === '\\' ? 2 : 1;
      i++;
    } else if (c === '/' && css[i + 1] === '*') {
      const close = css.indexOf('*/', i + 2);
      const end = close === -1 ? css.length : close + 2;
      ranges.push([i, end]);
      i = end;
    } else {
      i++;
    }
  }
  return ranges;
}

// Strip comments from the emitted script and stylesheet, nothing else. The
// user wants readable, unminified output without comments. Rolldown's
// `output.comments: false` removes JSDoc/legal/annotation comments but still
// prints its `// src/...` region markers, and Vite leaves `/*$vite$:1*/` in
// the CSS, so this removes what is left. Ranges come from Rolldown's parser,
// so `//` inside strings, templates and regex literals is never touched.
// Runs before vite-plugin-singlefile inlines the files.
function stripComments(): Plugin {
  return {
    name: 'tether:strip-comments',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        for (const file of Object.values(bundle)) {
          if (file.type === 'chunk') {
            file.code = cutRanges(file.code, jsCommentRanges(file.code));
          } else if (file.fileName.endsWith('.css')) {
            const css = String(file.source);
            file.source = cutRanges(css, cssCommentRanges(css));
          }
        }
      },
    },
  };
}

// Only tests/build/strip-comments-check.mjs sets this, together with
// TETHER_COMMENT_CHECK, to build once with comments (in memory) and prove that
// stripping them changes nothing else. A real build refuses it, so comments
// cannot leak into dist/.
const KEEP_COMMENTS = process.env.TETHER_KEEP_COMMENTS === '1';
if (KEEP_COMMENTS && process.env.TETHER_COMMENT_CHECK !== '1') {
  throw new Error('TETHER_KEEP_COMMENTS is reserved for tests/build/strip-comments-check.mjs');
}

// One self-contained dist/index.html: every script and stylesheet inlined,
// nothing else emitted (CLAUDE.md → Hard requirements).
export default defineConfig({
  plugins: [
    v1TagPlacement(),
    ...(KEEP_COMMENTS ? [] : [stripComments()]),
    viteSingleFile({ removeViteModuleLoader: true }),
  ],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Evergreen browsers only: pass v1's syntax through untransformed.
    target: 'esnext',
    // No minification and no dead-code elimination until the user decides to
    // re-enable them (a separate decision); dist keeps the source's AST,
    // only re-printed, with comments stripped by the plugin below.
    // `minify: false` alone still means Rolldown `minify: 'dce-only'`, which
    // folds constants and inlines single-use consts, hence the explicit
    // Rolldown options. The size budget is met without minifying.
    // Comments are the one thing dropped from the output (user decision:
    // readable unminified code, but without comments; the source keeps its
    // own). `output.comments: false` handles JSDoc/legal/annotation comments
    // and the stripComments plugin the rest; tests/build/strip-comments-check.mjs
    // proves the script's AST and the markup are otherwise unchanged. Without
    // this the comments of every extracted module would eat the size budget.
    minify: false,
    cssMinify: false,
    modulePreload: false,
    rolldownOptions: {
      treeshake: false,
      output: { minify: false, comments: KEEP_COMMENTS },
    },
    reportCompressedSize: false,
  },
});

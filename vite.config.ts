import { defineConfig, type Plugin } from 'vite';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { EMBEDDED_DOCS, buildCommit, injectDocs } from './scripts/embed-docs.mjs';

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

// The Claude guide and the board data contract (scripts/embed-docs.mjs) as
// inert blocks right after <title>, stamped with the commit they were built
// from. It runs after v1TagPlacement, which allows only one <script>, and
// their text is kept byte for byte: the build minifies the script and the
// stylesheet, never the HTML around them.
function embedDocs(): Plugin {
  return {
    name: 'tether:embed-docs',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const commit = buildCommit(process.env, () =>
          execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' }),
        );
        const texts = EMBEDDED_DOCS.map((d) => readFileSync(d.source, 'utf8'));
        return injectDocs(html, texts, commit);
      },
    },
  };
}

// One self-contained dist/index.html: every script and stylesheet inlined,
// nothing else emitted (CLAUDE.md → Hard requirements).
export default defineConfig({
  plugins: [v1TagPlacement(), embedDocs(), viteSingleFile({ removeViteModuleLoader: true })],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Evergreen browsers only: pass v1's syntax through untransformed.
    target: 'esnext',
    // Minified (user decision, with the markdown descriptions): the script
    // and stylesheet are minified, which also drops every comment
    // (`output.comments: false` covers legal and annotation comments too).
    // Tree-shaking stays off so every module's top-level code runs as written;
    // the e2e suite runs against this file.
    minify: true,
    cssMinify: true,
    modulePreload: false,
    rolldownOptions: {
      treeshake: false,
      output: { minify: true, comments: false },
    },
    reportCompressedSize: false,
  },
});

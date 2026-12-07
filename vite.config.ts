import { defineConfig, type Plugin } from 'vite';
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

// One self-contained dist/index.html: every script and stylesheet inlined,
// nothing else emitted (CLAUDE.md → Hard requirements).
export default defineConfig({
  plugins: [v1TagPlacement(), viteSingleFile({ removeViteModuleLoader: true })],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Evergreen browsers only: pass v1's syntax through untransformed.
    target: 'esnext',
    // No minification and no dead-code elimination while v1 is being
    // refactored, so dist runs v1's code exactly: same AST, only re-printed.
    // `minify: false` alone still means Rolldown `minify: 'dce-only'`, which
    // folds constants and inlines single-use consts, hence the explicit
    // Rolldown options. The size budget is met without minifying.
    minify: false,
    cssMinify: false,
    modulePreload: false,
    rolldownOptions: {
      treeshake: false,
      output: { minify: false },
    },
    reportCompressedSize: false,
  },
});

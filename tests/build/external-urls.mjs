// Finds URLs in a built HTML file that would make the browser fetch from
// another origin. Used by check-dist.mjs; exercised by self-test.mjs.
//
// The scan is textual, over the whole file (markup, inline CSS and inline JS),
// so it runs over several views of the text: as written, with JS string
// escapes undone (Rolldown prints `"<img src=\"https://…\">"`), with HTML
// entities decoded (`https&#58;//…`), and with both.

// Attributes and properties that load or navigate to a URL.
const URL_ATTRS =
  'src|href|xlink:href|srcset|imagesrcset|poster|action|formaction|background|data|ping';

/**
 * A URL is external when it names another origin: a scheme the browser fetches
 * over the network (http, https, ftp, ws, wss: with any number of slashes, as
 * browsers repair "https:/x"), any other "scheme://", or a scheme-relative
 * "//host" (backslashes count as slashes). data:, blob:, fragments and
 * relative paths are not external.
 * @param {string} value
 */
export function isExternal(value) {
  // URL parsers drop ASCII tab and newline anywhere, and trim C0 controls and spaces.
  const v = value.replace(/[\t\n\r]/g, '').replace(/^[\u0000-\u0020]+/, '');
  return (
    /^[\\/]{2}/.test(v) ||
    /^(?:https?|ftp|wss?):/i.test(v) ||
    /^[a-z][a-z0-9+.-]*:[\\/]{2}/i.test(v)
  );
}

/** Undo JS string escapes that can hide quotes, slashes or letters. */
function unescapeJs(text) {
  return text
    .replace(/\\u\{([0-9a-f]+)\}/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\x([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\(["'`/\\])/g, '$1');
}

const NAMED_ENTITIES = {
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  colon: ':',
  sol: '/',
  bsol: '\\',
  period: '.',
  lpar: '(',
  rpar: ')',
};

/** Decode numeric character references and the named ones that can spell a URL. */
function decodeEntities(text) {
  return text
    .replace(/&#x([0-9a-f]+);?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);?/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&([a-z]+);/gi, (m, name) => NAMED_ENTITIES[name.toLowerCase()] ?? m);
}

/** Every quoted string literal in a snippet (attribute values, JS/CSS strings). */
const literalsIn = (snippet) => [...snippet.matchAll(/(["'`])([\s\S]*?)\1/g)].map((m) => m[2]);

/** srcset candidates: "url [descriptor], url [descriptor], …" */
const srcsetUrls = (value) =>
  value
    .split(',')
    .map((c) => c.trim().split(/\s+/)[0] ?? '')
    .filter(Boolean);

/** URL from a meta refresh content value: "5; url=https://…" */
const refreshUrl = (content) =>
  /^\s*[\d.]*\s*[;,]?\s*(?:url\s*=\s*)?["']?([^"'\s]*)/i.exec(content)?.[1] ?? '';

// Each rule: [label, regex, (match) => candidate URLs].
const RULES = [
  [
    'attribute or property',
    new RegExp(`(?:^|[^\\w-])(${URL_ATTRS})\\s*=\\s*(["'\`])([\\s\\S]*?)\\2`, 'gi'),
    (m) => (/srcset/i.test(m[1]) ? srcsetUrls(m[3]) : [m[3]]),
  ],
  [
    'bracket property',
    new RegExp(`\\[\\s*(["'\`])(${URL_ATTRS})\\1\\s*\\]\\s*=\\s*(["'\`])([\\s\\S]*?)\\3`, 'gi'),
    (m) => (/srcset/i.test(m[2]) ? srcsetUrls(m[4]) : [m[4]]),
  ],
  [
    'attribute map',
    new RegExp(`[{,]\\s*(["'\`]?)(${URL_ATTRS})\\1\\s*:\\s*(["'\`])([\\s\\S]*?)\\3`, 'gi'),
    (m) => (/srcset/i.test(m[2]) ? srcsetUrls(m[4]) : [m[4]]),
  ],
  [
    'unquoted attribute',
    new RegExp(`(?:^|[^\\w-])(${URL_ATTRS})\\s*=\\s*([^\\s"'\`>]+)`, 'gi'),
    (m) => [m[2]],
  ],
  [
    'setAttribute()',
    new RegExp(
      `\\bsetAttribute(?:NS)?\\s*\\(\\s*(?:[^,()]*,\\s*)?(["'\`])(${URL_ATTRS})\\1\\s*,\\s*(["'\`])([\\s\\S]*?)\\3`,
      'gi',
    ),
    (m) => (/srcset/i.test(m[2]) ? srcsetUrls(m[4]) : [m[4]]),
  ],
  [
    'meta refresh',
    /<meta\b[^>]*http-equiv\s*=\s*["']?refresh[^>]*>/gi,
    (m) => {
      const content = /\bcontent\s*=\s*(["'])([\s\S]*?)\1/i.exec(m[0]);
      return content ? [refreshUrl(content[2])] : [];
    },
  ],
  ['CSS url()', /\burl\(\s*(["'])([\s\S]*?)\1\s*\)/gi, (m) => [m[2]]],
  ['CSS url()', /\burl\(\s*([^"'\s)][^)]*)\)/gi, (m) => [m[1].trim()]],
  ['CSS @import', /@import\s+(["'])([\s\S]*?)\1/gi, (m) => [m[2]]],
  ['CSS image-set()', /\bimage-set\(((?:[^()]|\([^()]*\))*)\)/gi, (m) => literalsIn(m[1])],
  [
    'static import/export',
    /\b(?:import|export)\s*(?:[\w*{}\s,$]+\s*from\s*)?(["'])([^"']*)\1/g,
    (m) => [m[2]],
  ],
  ['dynamic import()', /\bimport\s*\(\s*(["'`])([\s\S]*?)\1/g, (m) => [m[2]]],
  ['fetch()', /\bfetch\s*\(\s*(["'`])([\s\S]*?)\1/g, (m) => [m[2]]],
  [
    'new URL()',
    /\bnew\s+URL\s*\(([^)]*)\)/g,
    // A literal localhost base only anchors a relative URL; it is never fetched.
    (m) => literalsIn(m[1]).filter((u, i) => !(i > 0 && /^https?:\/\/localhost\/?$/i.test(u))),
  ],
];

/**
 * @param {string} html
 * @returns {{ label: string, url: string, line: number }[]}
 */
export function findExternalUrls(html) {
  const views = [html, unescapeJs(html), decodeEntities(html), decodeEntities(unescapeJs(html))];
  const seen = new Set();
  const found = [];
  for (const text of new Set(views)) {
    for (const [label, re, urlsOf] of RULES) {
      for (const m of text.matchAll(re)) {
        // Decoding keeps every newline, so line numbers agree across views
        // (unless an escape itself decodes to a newline; then they are close).
        const line = text.slice(0, m.index).split('\n').length;
        for (const url of urlsOf(m)) {
          const key = `${label}\u0000${line}\u0000${url}`;
          if (!isExternal(url) || seen.has(key)) continue;
          seen.add(key);
          found.push({ label, url, line });
        }
      }
    }
  }
  return found.sort((a, b) => a.line - b.line);
}

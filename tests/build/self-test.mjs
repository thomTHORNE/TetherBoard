#!/usr/bin/env node
// Self-test for the check:dist checker, run before it by `npm run check:dist`.
// - every file in fixtures/external/ must be flagged, by the rule named below;
// - every file in fixtures/clean/ must not be flagged;
// - checkDist() must fail on a missing dir, extra files and an over-budget file.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDist, checkGuide } from './check-dist.mjs';
import { guideBlock, injectGuide } from '../../scripts/claude-guide.mjs';
import { findExternalUrls } from './external-urls.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const fixtures = join(here, 'fixtures');

// Fixture file → the rule that must catch it.
const EXPECTED = {
  'attr-plain.html': 'attribute or property',
  'attr-js-escaped-double.html': 'attribute or property',
  'attr-js-escaped-single.html': 'attribute or property',
  'attr-js-hex-escaped.html': 'attribute or property',
  'attr-multiline-value.html': 'attribute or property',
  'attr-unquoted.html': 'unquoted attribute',
  'attr-srcset-later-candidate.html': 'attribute or property',
  'attr-backslash-scheme-relative.html': 'attribute or property',
  'attr-scheme-relative.html': 'attribute or property',
  'attr-one-slash.html': 'attribute or property',
  'attr-numeric-entity.html': 'attribute or property',
  'attr-named-entity.html': 'attribute or property',
  'property-assignment.html': 'attribute or property',
  'set-attribute.html': 'setAttribute()',
  'set-attribute-ns.html': 'setAttribute()',
  'meta-refresh.html': 'meta refresh',
  'meta-refresh-content-first.html': 'meta refresh',
  'css-url-quoted.html': 'CSS url()',
  'css-url-unquoted.html': 'CSS url()',
  'css-import.html': 'CSS @import',
  'css-image-set.html': 'CSS image-set()',
  'js-static-import.html': 'static import/export',
  'js-side-effect-import.html': 'static import/export',
  'js-export-from.html': 'static import/export',
  'js-dynamic-import.html': 'dynamic import()',
  'js-fetch.html': 'fetch()',
  'js-new-url.html': 'new URL()',
  'js-new-url-base.html': 'new URL()',
  'bracket-property.html': 'bracket property',
  'attribute-map.html': 'attribute map',
  'attribute-map-quoted-key.html': 'attribute map',
  'data-attribute.html': 'attribute or property',
  'ping-attribute.html': 'attribute or property',
};

const failures = [];
const read = (...p) => readFileSync(join(...p), 'utf8');

const externalFiles = readdirSync(join(fixtures, 'external')).sort();
for (const file of externalFiles) {
  const want = EXPECTED[file];
  if (!want) {
    failures.push(`fixtures/external/${file}: no expected rule listed in self-test.mjs`);
    continue;
  }
  const labels = findExternalUrls(read(fixtures, 'external', file)).map((f) => f.label);
  if (!labels.includes(want)) {
    failures.push(
      `fixtures/external/${file}: expected "${want}", got ${labels.length ? labels.join(', ') : 'nothing'}`,
    );
  }
}
for (const file of Object.keys(EXPECTED)) {
  if (!externalFiles.includes(file)) failures.push(`fixtures/external/${file} is missing`);
}

const cleanInputs = [
  ...readdirSync(join(fixtures, 'clean')).map((f) => [
    `fixtures/clean/${f}`,
    read(fixtures, 'clean', f),
  ]),
];
for (const [name, html] of cleanInputs) {
  for (const f of findExternalUrls(html)) {
    failures.push(`${name}: false positive "${f.label}" at line ${f.line}: ${f.url}`);
  }
}

// checkDist() on throwaway dist directories.
const tmp = mkdtempSync(join(tmpdir(), 'check-dist-'));
try {
  const clean = read(fixtures, 'clean', 'allowed-urls.html');
  const distWith = (name, files) => {
    const dir = join(tmp, name);
    mkdirSync(dir);
    for (const [file, body] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), body);
    }
    return dir;
  };
  const cases = [
    ['a clean single file', distWith('ok', { 'index.html': clean }), true],
    ['a missing dist/', join(tmp, 'missing'), false],
    ['a second file', distWith('two', { 'index.html': clean, 'app.js': '' }), false],
    ['a nested extra file', distWith('nested', { 'index.html': clean, 'assets/a.css': '' }), false],
    ['no index.html', distWith('none', { 'other.html': clean }), false],
    [
      'an external URL',
      distWith('ext', { 'index.html': read(fixtures, 'external', 'attr-plain.html') }),
      false,
    ],
  ];
  for (const [what, dir, shouldPass] of cases) {
    const passed = checkDist(dir).failures.length === 0;
    if (passed !== shouldPass)
      failures.push(`checkDist with ${what}: expected ${shouldPass ? 'pass' : 'fail'}`);
  }
  const size = Buffer.byteLength(clean);
  if (checkDist(join(tmp, 'ok'), size).failures.length)
    failures.push('checkDist: file exactly at budget must pass');
  if (!checkDist(join(tmp, 'ok'), size - 1).failures.length)
    failures.push('checkDist: file over budget must fail');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

// checkGuide(): exactly one inert block, right after <title>, equal to the source.
{
  const md = '# Guide\n\n  kept  as written\n';
  const page = '<meta charset="utf-8">\n<title>T</title>\n<div></div>\n';
  const good = injectGuide(page, md);
  const guideCases = [
    ['the guide embedded once', good, true],
    ['no guide', page, false],
    ['the guide twice', injectGuide(page, md).replace('<div>', guideBlock(md) + '<div>'), false],
    ['a guide whose text differs', injectGuide(page, md + 'x'), false],
    ['a guide with whitespace changed', good.replace('  kept  as', ' kept as'), false],
    ['an executable guide', good.replace('text/markdown', 'module'), false],
    ['a guide away from <title>', page + guideBlock(md), false],
  ];
  for (const [what, html, shouldPass] of guideCases) {
    const passed = checkGuide(html, md).length === 0;
    if (passed !== shouldPass)
      failures.push(`checkGuide with ${what}: expected ${shouldPass ? 'pass' : 'fail'}`);
  }
}

if (failures.length) {
  console.error('check:dist self-test failed:');
  failures.forEach((f) => console.error('  ' + f));
  process.exit(1);
}
console.log(
  `check:dist self-test: OK (${externalFiles.length} external fixtures caught, ${cleanInputs.length} clean inputs pass, checkDist and checkGuide cases pass)`,
);

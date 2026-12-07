#!/usr/bin/env node
// Fails when the working tree changes a path the given agent role may not change.
// Usage: node scripts/check-scope.mjs <role> [base-ref]   (base-ref defaults to HEAD)
// Compares the working tree (committed + uncommitted + untracked) against base-ref,
// using the globs in .claude/role-scopes.json.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [role, base = 'HEAD'] = process.argv.slice(2);
const config = JSON.parse(readFileSync(new URL('../.claude/role-scopes.json', import.meta.url), 'utf8'));
const scope = config.roles[role];
if (!role || !scope) {
  console.error(`usage: check-scope.mjs <role> [base-ref]\nroles: ${Object.keys(config.roles).join(', ')}`);
  process.exit(2);
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).split('\n').filter(Boolean);
const changed = [...new Set([
  ...git('diff', '--name-only', base),
  ...git('ls-files', '--others', '--exclude-standard'),
])].sort();

const toRegExp = (glob) => new RegExp('^' + glob
  .replace(/[.+^${}()|[\]\\]/g, '\\$&')
  .replace(/\*\*\//g, '\u0001')
  .replace(/\*\*/g, '\u0000')
  .replace(/\*/g, '[^/]*')
  .replace(/\?/g, '[^/]')
  .replace(/\u0001/g, '(?:.*/)?')
  .replace(/\u0000/g, '.*') + '$');
const matchesAny = (path, globs = []) => globs.some((g) => toRegExp(g).test(path));

const violations = changed.filter((p) =>
  matchesAny(p, config.denyAll) || matchesAny(p, scope.deny) || !matchesAny(p, scope.allow));

if (violations.length) {
  console.error(`check-scope: role "${role}" changed ${violations.length} path(s) outside its scope:`);
  violations.forEach((p) => console.error('  ' + p));
  process.exit(1);
}
console.log(`check-scope: role "${role}" OK (${changed.length} changed path(s) vs ${base})`);

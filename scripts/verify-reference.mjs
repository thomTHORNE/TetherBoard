#!/usr/bin/env node
// Fails when reference/v1.html no longer matches its recorded checksum.
// v1 is the oracle for every parity test; it must never change.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const root = new URL('../reference/', import.meta.url);
const expected = readFileSync(new URL('v1.sha256', root), 'utf8').trim().split(/\s+/)[0];
const actual = createHash('sha256').update(readFileSync(new URL('v1.html', root))).digest('hex');

if (actual !== expected) {
  console.error(`verify-reference: reference/v1.html was modified\n  expected ${expected}\n  actual   ${actual}`);
  process.exit(1);
}
console.log('verify-reference: reference/v1.html OK');

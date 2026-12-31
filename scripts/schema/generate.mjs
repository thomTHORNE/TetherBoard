#!/usr/bin/env node
// Generates docs/schema/board.schema.json, group.schema.json and crosslink.schema.json from src/schema/types.ts.
// Usage: node scripts/schema/generate.mjs          write the schema
//        node scripts/schema/generate.mjs --check  exit 1 if a committed schema is stale
//
// Shape (properties, optionality, unions, nesting, doc comments) comes from the
// TypeScript types through the compiler API. What types cannot say (limits,
// integers, patterns) comes from LIMITS below, each entry citing the line in
// src/schema/clean.ts that enforces it. A property in LIMITS that no longer
// exists in the types fails the run, so the table cannot drift silently.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = new URL('../../', import.meta.url);
const typesPath = fileURLToPath(new URL('src/schema/types.ts', root));

// The document types reachable from BoardDoc, in output order.
const ENTRY = 'BoardDoc';
// The grouping document, a schema of its own.
const GROUP_ENTRY = 'GroupDoc';
// The link between two boards, a schema of its own.
const CROSSLINK_ENTRY = 'CrosslinkDoc';

// "Interface.property" -> extra JSON Schema keywords. Line numbers: src/schema/clean.ts.
const LIMITS = {
  // body.ts nameOf (trim, 'Untitled board' if blank, cut to 80); bodyOf: +createdAt || 0.
  'BoardDoc.name': { minLength: 1, maxLength: 80 },
  // clean() max(0, floor(+seq || 0)), then raised to the highest num.
  'Board.seq': { type: 'integer', minimum: 0 },
  // clean() Math.round(+v || 0).
  'Card.x': { type: 'integer' },
  'Card.y': { type: 'integer' },
  // clean() round(min(image ? 1400 : 720, max(200, w))), only if w > 0.
  // The maximum depends on image, so it lives in CARD_RULES below.
  'Card.w': { type: 'integer', minimum: 200 },
  // clean() round(h), only if h > 0; no other limit.
  'Card.h': { type: 'integer', minimum: 1 },
  // clean() floor(num), first card with a number keeps it.
  'Card.num': { type: 'integer', minimum: 1 },
  // clean() max(0, floor(mseq)), at least the highest pin n.
  'Card.mseq': { type: 'integer', minimum: 0 },
  'Comment.at': { type: 'integer', minimum: 0 },
  // clean() drops blank text and cuts it to COMMENT_MAX.
  'Comment.text': { minLength: 1, maxLength: 4000 },
  // clean() /^#[0-9a-f]{6}$/i, else #7d7a75.
  'Tag.color': { pattern: '^#[0-9a-fA-F]{6}$' },
  // clean() asset.slice(0, 200), w and h max(0, round(v)).
  'CardImage.asset': { minLength: 1, maxLength: 200 },
  'CardImage.w': { type: 'integer', minimum: 0 },
  'CardImage.h': { type: 'integer', minimum: 0 },
  // clean() floor(n); positive and unique per card after cleaning.
  'Pin.n': { type: 'integer', minimum: 1 },
  // clean() clamped to [0, 1].
  'Pin.x': { minimum: 0, maximum: 1 },
  'Pin.y': { minimum: 0, maximum: 1 },
  // clean() String(note).slice(0, 500).
  'Pin.note': { maxLength: 500 },
  // clean() only with both w and h > 0; at least 0.01, at most 1 (and 1 - x).
  'Pin.w': { minimum: 0.01, maximum: 1 },
  'Pin.h': { minimum: 0.01, maximum: 1 },
  // clean() trimmed, non-blank, cut to 60.
  'Link.label': { minLength: 1, maxLength: 60 },
  // clean() title cut to 80; x, y rounded; w >= 160, h >= 100.
  'Frame.title': { maxLength: 80 },
  'Frame.x': { type: 'integer' },
  'Frame.y': { type: 'integer' },
  'Frame.w': { type: 'integer', minimum: 160 },
  'Frame.h': { type: 'integer', minimum: 100 },
  // cleanLanes() title trimmed, non-blank, cut to 80; at rounded.
  'Lane.title': { minLength: 1, maxLength: 80 },
  'Lane.at': { type: 'integer' },
  // group.ts cleanGroup(): names trimmed, a fallback if blank, cut to 80; an id is a non-empty string.
  'GroupDoc.name': { minLength: 1, maxLength: 80 },
  'Sheet.id': { minLength: 1 },
  'Sheet.name': { minLength: 1, maxLength: 80 },
  // crosslink.ts cleanCrosslink(): ids are non-empty, num a positive integer or 0, title and label trimmed and cut.
  'CrosslinkEnd.board': { minLength: 1 },
  'CrosslinkEnd.card': { minLength: 1 },
  'CrosslinkEnd.num': { type: 'integer', minimum: 0 },
  'CrosslinkEnd.title': { maxLength: 80 },
  'CrosslinkDoc.label': { minLength: 1, maxLength: 60 },
};

// Cross-field rules on Card that per-property limits cannot say.
const CARD_RULES = {
  // clean() the 720 cap applies unless the card has an image (1400).
  allOf: [
    {
      if: { required: ['image'] },
      then: { properties: { w: { maximum: 1400 } } },
      else: { properties: { w: { maximum: 720 } } },
    },
  ],
  // clean() marks and mseq exist only with a valid image; otherwise dropped.
  // commentsResolved exists only with comments.
  dependentRequired: { marks: ['image'], mseq: ['image'], commentsResolved: ['comments'] },
};

const program = ts.createProgram([typesPath], { strict: true, noEmit: true });
const source = program.getSourceFile(typesPath);
if (!source) throw new Error('cannot read ' + typesPath);

/** @type {Map<string, ts.InterfaceDeclaration>} */
const interfaces = new Map();
/** @type {Map<string, ts.TypeAliasDeclaration>} */
const aliases = new Map();
for (const st of source.statements) {
  if (ts.isInterfaceDeclaration(st)) interfaces.set(st.name.text, st);
  else if (ts.isTypeAliasDeclaration(st)) aliases.set(st.name.text, st);
}

const docOf = (node) => {
  const text = ts
    .getJSDocCommentsAndTags(node)
    .filter(ts.isJSDoc)
    .map((d) => ts.getTextOfJSDocComment(d.comment) ?? '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text || undefined;
};

const usedLimits = new Set();
const defs = new Map();

function schemaOfType(node) {
  switch (node.kind) {
    case ts.SyntaxKind.StringKeyword:
      return { type: 'string' };
    case ts.SyntaxKind.NumberKeyword:
      return { type: 'number' };
    case ts.SyntaxKind.BooleanKeyword:
      return { type: 'boolean' };
    default:
  }
  if (ts.isLiteralTypeNode(node) && ts.isStringLiteral(node.literal)) {
    return { const: node.literal.text };
  }
  // The board lock is the literal `true`.
  if (ts.isLiteralTypeNode(node) && node.literal.kind === ts.SyntaxKind.TrueKeyword) {
    return { const: true };
  }
  // Number literals, negative ones included (a lane's side is `1 | -1`).
  if (ts.isLiteralTypeNode(node) && ts.isNumericLiteral(node.literal)) {
    return { const: Number(node.literal.text) };
  }
  if (
    ts.isLiteralTypeNode(node) &&
    ts.isPrefixUnaryExpression(node.literal) &&
    node.literal.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(node.literal.operand)
  ) {
    return { const: -Number(node.literal.operand.text) };
  }
  if (ts.isParenthesizedTypeNode(node)) return schemaOfType(node.type);
  if (ts.isArrayTypeNode(node)) return { type: 'array', items: schemaOfType(node.elementType) };
  if (ts.isUnionTypeNode(node)) {
    const parts = node.types.map(schemaOfType);
    if (parts.every((p) => 'const' in p)) return { enum: parts.map((p) => p.const) };
    return { anyOf: parts };
  }
  if (ts.isTypeReferenceNode(node)) {
    const name = node.typeName.getText(source);
    if (name === 'Record') {
      return { type: 'object', additionalProperties: schemaOfType(node.typeArguments[1]) };
    }
    if (aliases.has(name)) return schemaOfType(aliases.get(name).type);
    if (interfaces.has(name)) {
      defineInterface(name);
      return { $ref: '#/$defs/' + name };
    }
  }
  throw new Error('unsupported type: ' + node.getText(source));
}

// Properties of an interface including those it extends, base first.
function membersOf(name) {
  const decl = interfaces.get(name);
  const own = decl.members.filter(ts.isPropertySignature).map((m) => ({ owner: name, m }));
  const bases = (decl.heritageClauses ?? [])
    .flatMap((h) => h.types)
    .flatMap((t) => membersOf(t.expression.getText(source)));
  return [...bases, ...own];
}

function objectSchema(name) {
  const properties = {};
  const required = [];
  for (const { owner, m } of membersOf(name)) {
    const key = m.name.getText(source);
    let prop = schemaOfType(m.type);
    const limit = LIMITS[owner + '.' + key] ?? LIMITS[name + '.' + key];
    if (limit) {
      usedLimits.add(LIMITS[owner + '.' + key] ? owner + '.' + key : name + '.' + key);
      prop = { ...prop, ...limit };
    }
    const doc = docOf(m);
    if (doc) prop = { ...prop, description: doc };
    properties[key] = prop;
    if (!m.questionToken) required.push(key);
  }
  const out = { type: 'object', additionalProperties: false, properties, required };
  const doc = docOf(interfaces.get(name));
  return doc ? { description: doc, ...out } : out;
}

function defineInterface(name) {
  if (defs.has(name)) return;
  defs.set(name, null); // reserve the slot so cycles and order are stable
  defs.set(name, objectSchema(name));
}

const entry = objectSchema(ENTRY);
// The entry's own references define the rest.
if (!defs.has('Card')) throw new Error('Card definition not found for CARD_RULES');
defs.set('Card', { ...defs.get('Card'), ...CARD_RULES });
// cleanLanes() keeps a sub-lane only with both parent and side, and a top lane with neither.
if (!defs.has('Lane')) throw new Error('Lane definition not found');
defs.set('Lane', {
  ...defs.get('Lane'),
  dependentRequired: { parent: ['side'], side: ['parent'] },
});
const sortedDefs = Object.fromEntries([...defs.entries()].filter(([, v]) => v).sort());

defs.clear();
const groupEntry = objectSchema(GROUP_ENTRY);
const groupDefs = Object.fromEntries([...defs.entries()].sort());

defs.clear();
const crosslinkEntry = objectSchema(CROSSLINK_ENTRY);
const crosslinkDefs = Object.fromEntries([...defs.entries()].sort());

const unused = Object.keys(LIMITS).filter((k) => !usedLimits.has(k));
if (unused.length)
  throw new Error('LIMITS entries without a matching property: ' + unused.join(', '));

const schema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://tetherboard.invalid/board.schema.json',
  title: 'TetherBoard board document',
  description:
    'The canonical body of one document at boards/<id> in the artifact db. Generated by scripts/schema/generate.mjs from src/schema/types.ts; do not edit. ' +
    'The app is more lenient than this schema: clean() repairs or drops bad values instead of rejecting them (see docs/board-format.md). ' +
    'Passing this schema does not mean clean() leaves the document unchanged: it trims names and labels, caps lengths (clean() counts UTF-16 code units, this schema counts code points), adds marks and mseq to a valid image, drops marks and mseq without an image, rewrites type tags to the canonical label and colour, drops a second type tag, and removes links to missing cards and cards from the wrong frame. ' +
    'Cards missing "num" still load; the app assigns one. Unknown keys are dropped on the next save.',
  ...entry,
  $defs: sortedDefs,
};

const groupSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://tetherboard.invalid/group.schema.json',
  title: 'TetherBoard grouping document',
  description:
    'The canonical body of one document at groups/<id> in the artifact db: boards grouped as the sheets of one board. Generated by scripts/schema/generate.mjs from src/schema/types.ts; do not edit. ' +
    'The app is more lenient than this schema: cleanGroup() repairs or drops bad values instead of rejecting them (see docs/board-format.md).',
  ...groupEntry,
  $defs: groupDefs,
};

const crosslinkSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://tetherboard.invalid/crosslink.schema.json',
  title: 'TetherBoard link between boards',
  description:
    'The canonical body of one document at crosslinks/<id> in the artifact db: a link between cards of two boards. Generated by scripts/schema/generate.mjs from src/schema/types.ts; do not edit. ' +
    'The app is more lenient than this schema: cleanCrosslink() repairs bad values, and ignores a document without two cards on two different boards (see docs/board-format.md).',
  ...crosslinkEntry,
  $defs: crosslinkDefs,
};

const outputs = {
  'board.schema.json': schema,
  'group.schema.json': groupSchema,
  'crosslink.schema.json': crosslinkSchema,
};

for (const [name, value] of Object.entries(outputs)) {
  const path = fileURLToPath(new URL('docs/schema/' + name, root));
  const text = JSON.stringify(value, null, 2) + '\n';
  if (!process.argv.includes('--check')) {
    writeFileSync(path, text);
    console.log('wrote ' + path);
    continue;
  }
  let current = '';
  try {
    current = readFileSync(path, 'utf8');
  } catch {
    // Missing counts as stale.
  }
  if (current === text) console.log(name + ' is up to date');
  else {
    console.error(`docs/schema/${name} is out of date; run: node scripts/schema/generate.mjs`);
    process.exitCode = 1;
  }
}

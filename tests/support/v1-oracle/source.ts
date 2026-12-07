// Reads v1 out of the frozen reference file at test time: its head and body
// markup, its script, and the names of the script's top-level bindings. The
// reference is never edited and nothing here depends on line numbers: the
// script's structure is found with the TypeScript parser.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// Not `new URL(..., import.meta.url)`: under Vitest's happy-dom environment
// the global URL is happy-dom's, which fileURLToPath rejects.
export const V1_REFERENCE_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../reference/v1.html',
);

export type V1Names = {
  /** Function declarations and `const` arrow functions / function
   * expressions at the top level of v1's IIFE. */
  functions: readonly string[];
  /** Top-level `let` bindings: v1's mutable state. */
  state: readonly string[];
  /** Every other top-level `const`. */
  constants: readonly string[];
};

export type V1Source = {
  /** Everything before the body: meta, title, icon link and the stylesheet. */
  headMarkup: string;
  /** v1's own body markup, everything between the stylesheet and the script. */
  bodyMarkup: string;
  /** The script's text, exactly as in the reference. */
  script: string;
  /** Lines in the reference file before the script's first line, so stack
   * traces can point at reference/v1.html. */
  scriptLineOffset: number;
  /** Offset in `script` just after the IIFE body's opening brace. */
  bodyStart: number;
  names: V1Names;
};

let cached: V1Source | null = null;

const only = (html: string, token: string): number => {
  const first = html.indexOf(token);
  if (first < 0 || html.indexOf(token, first + 1) >= 0) {
    throw new Error(`v1-oracle: expected exactly one "${token}" in ${V1_REFERENCE_PATH}`);
  }
  return first;
};

/** Reads and parses the reference (once per test worker). */
export function readV1Source(): V1Source {
  if (cached) return cached;
  const html = readFileSync(V1_REFERENCE_PATH, 'utf8');
  const styleEnd = only(html, '</style>') + '</style>'.length;
  const scriptOpen = only(html, '<script>');
  const scriptStart = scriptOpen + '<script>'.length;
  const scriptEnd = only(html, '</script>');
  if (!(styleEnd < scriptOpen && scriptStart <= scriptEnd)) {
    throw new Error('v1-oracle: unexpected layout of reference/v1.html');
  }
  const script = html.slice(scriptStart, scriptEnd);
  const { bodyStart, names } = analyse(script);
  cached = {
    headMarkup: html.slice(0, styleEnd),
    bodyMarkup: html.slice(styleEnd, scriptOpen),
    script,
    scriptLineOffset: html.slice(0, scriptStart).split('\n').length - 1,
    bodyStart,
    names,
  };
  return cached;
}

/** Finds v1's IIFE, `(() => { ... })();`, and its top-level bindings. */
function analyse(script: string): { bodyStart: number; names: V1Names } {
  const file = ts.createSourceFile('v1.js', script, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const statements = file.statements;
  const iife = statements[0];
  const fail = (why: string): never => {
    throw new Error(`v1-oracle: ${why}; the script is expected to be one (() => { ... })();`);
  };
  if (statements.length !== 1 || !iife || !ts.isExpressionStatement(iife)) {
    return fail('the script has more than one top-level statement');
  }
  const call = iife.expression;
  if (!ts.isCallExpression(call) || call.arguments.length !== 0) return fail('no IIFE call');
  const callee = call.expression;
  const arrow = ts.isParenthesizedExpression(callee) ? callee.expression : null;
  if (!arrow || !ts.isArrowFunction(arrow) || !ts.isBlock(arrow.body)) {
    return fail('the IIFE is not an arrow function with a block body');
  }

  const functions: string[] = [];
  const state: string[] = [];
  const constants: string[] = [];
  const bindingNames = (name: ts.BindingName): string[] =>
    ts.isIdentifier(name)
      ? [name.text]
      : name.elements.flatMap((e) => (ts.isOmittedExpression(e) ? [] : bindingNames(e.name)));

  for (const st of arrow.body.statements) {
    if (ts.isFunctionDeclaration(st) && st.name) {
      functions.push(st.name.text);
    } else if (ts.isVariableStatement(st)) {
      const flags = st.declarationList.flags;
      const isLet = (flags & ts.NodeFlags.Let) !== 0;
      const isConst = (flags & ts.NodeFlags.Const) !== 0;
      if (!isLet && !isConst) fail('a top-level `var`, which the oracle does not expect');
      for (const d of st.declarationList.declarations) {
        const init = d.initializer;
        const isFn = !!init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init));
        const target = isLet ? state : isFn ? functions : constants;
        target.push(...bindingNames(d.name));
      }
    }
  }
  return {
    bodyStart: arrow.body.getStart(file) + 1,
    names: { functions, state, constants },
  };
}

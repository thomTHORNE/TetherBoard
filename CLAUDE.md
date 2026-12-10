# TetherBoard

An infinite-canvas thinking board (cards, links, frames, image pins, tags, multiple boards) that ships as **one HTML file** and runs as a **Claude artifact**. It saves boards through the artifact `db` capability (collection `boards`, one document per board) and falls back to `localStorage` outside Claude. Claude collaborates on a board by reading and writing those board documents.

## Hard requirements

1. **One file.** The build output is a single self-contained `dist/index.html`: all JS and CSS inlined, no external requests (no CDNs, web fonts or remote images).
2. **Claude artifact.** The page reaches the platform only through `window.claude.use(name)` (`db`, `assets`, `downloads`, `desktop`) and keeps working on `localStorage` when that is absent. The API contract is in `docs/runtime/`.
3. **Compatible data.** Every board document v1 saved must load unchanged. DOM ids, class names, storage keys (`tether-boards-v2`, `tether-board-v1`, `tether-view-v2-*`, `tether-last-board`, `tether-img-*`) and db paths (`boards/<id>`) are behaviour, not implementation details.

## Status

v1 is being refactored into typed modules. **Until the refactor is finished, behaviour must stay identical to `reference/v1.html`.**

- Plan and phases: `docs/archive/refactor-plan.md`
- Progress log, current phase, open decisions: `docs/progress.md`
- Platform API (authoritative): `docs/runtime/`

## Layout

```
reference/v1.html          frozen v1 production file, the oracle. NEVER edit.
reference/v1.sha256        its checksum, verified by scripts/verify-reference.mjs
src/
  main.ts                  boot only (v1's script lived in legacy/app.js until Phase 4 ended)
  types/claude.d.ts        window.claude API subset the app uses
  schema/ geometry/ graph/ history/ tidy/ filter/ sync/   pure logic, no DOM
  store/                   the one place shared mutable state lives
  features/<feature>/      DOM + interaction code (cards, links, frames, pins, ...)
  util/                    small DOM, storage, id, text and async helpers
  styles/
tests/
  support/                 fake window.claude, v1 oracle loader
  unit/                    Vitest, including differential tests against v1
  e2e/                     Playwright parity scenarios (v1 vs dist)
docs/                      plan, progress, architecture map, board format and schema
.claude/agents/            single-purpose agent definitions
.claude/role-scopes.json   which paths each agent role may change
scripts/                   check-scope, verify-reference, schema generator
```

## Code rules

- TypeScript `strict`. No `any`; take `unknown` at boundaries and narrow. `@ts-expect-error` only with a reason on the same line.
- One concern per module. Pure-logic modules touch no DOM and hold no module-level mutable state. Shared mutable state lives only in `src/store/`.
- Named exports only. File names kebab-case, types PascalCase, functions and variables camelCase, constants UPPER_SNAKE.
- No new runtime dependencies. New dev dependencies need the user's approval (ask the orchestrator).
- Data from the db, imported files or other viewers is never markup: use `textContent`, or escape `& < > " '` before it joins an HTML or SVG string.
- Comments explain why, not what. Keep v1's intent visible where the code is subtle.
- Formatting is Prettier's job; don't hand-format or reformat code you didn't otherwise change.

## Refactor rules

- A refactor never changes behaviour. Bug fixes and features are separate tasks, approved by the user, done after the refactor of that area.
- Found a v1 bug? Don't fix it. Preserve it, mark it with a `// v1-quirk: <what and why it matters>` comment, and list it in your handoff.
- Tests define behaviour and v1 is the oracle. Never weaken, skip or delete a test to make a check pass. Escalate instead.
- One task is one module or one concern. Anything else you notice goes under **Follow-ups** in the handoff.

## Checks

Every task must pass the checks before handoff. Once the scaffold exists, `npm run check` runs all of them in this order:

1. `verify-reference`: `reference/v1.html` matches `reference/v1.sha256`
2. `typecheck`: `tsc --noEmit`
3. `lint`: ESLint + Prettier check
4. `schema:check`: `docs/schema/board.schema.json` matches `src/schema/types.ts` (`node scripts/schema/generate.mjs --check`)
5. `test:unit`: Vitest
6. `build`: Vite single-file build
7. `check:dist`: exactly one output file, no external URLs in `src`/`href`/`url()`/`import`, size within budget
8. `test:e2e`: Playwright parity against v1
9. `test:harness`: self-tests of the fake runtime and the v1 oracle loader

**Size budget:** `dist/index.html` ≤ 202,810 bytes (115% of v1's 176,357) while minification stays off; it tightens again if the user decides to turn minification back on.

Before the scaffold exists, the only check is `node scripts/verify-reference.mjs`.

### Test budget (usage quota is limited)

- While iterating, run only the spec or test file you are working on, on the `dist` project only, with a quiet reporter, and keep only the tail of the output: `npx playwright test tests/e2e/<spec> --project=dist --reporter=line 2>&1 | tail -20`, `npx vitest run <file> 2>&1 | tail -20`. Never read full test listings into context.
- Run both projects once a spec is finished. Run `npm run check` once, at the end of the task, with `2>&1 | tail -15`.
- Repeat runs: `--repeat-each=2`, once, on the new or changed specs only. Never on the whole suite.
- Mutation evidence: at most 3 mutants per task, each run only against the spec it targets, on `dist`.
- Reviewers: don't re-run the whole suite if the orchestrator's handoff shows it green; re-run only the changed specs, plus at most 3 mutants of your own.
- Parallel agents: give each its own ports with `PW_DIST_PORT` / `PW_V1_PORT`.
- Handoffs are short: one line per spec (count, result), a mutant table, the checks. No per-test listings.

## Agent workflow

- Roles are defined in `.claude/agents/`. A role may change only the paths that `.claude/role-scopes.json` allows it. `node scripts/check-scope.mjs <role> <base-ref>` enforces this.
- Agents work in their own worktree and **do not commit**. The orchestrator (the main session) runs the checks and the scope check, commits, merges into the development branch and pushes.
- At the start of every task, read this file, the current phase in `docs/archive/refactor-plan.md`, and every input the task prompt lists.
- Stop and escalate instead of guessing when a check fails for a reason outside your scope, the task needs a file outside your scope, the task needs a new dependency, or v1's behaviour is ambiguous.
- Your final message is the handoff and uses exactly these headings:

```
## Summary
## Files changed
## Checks          (each command and its result)
## v1 quirks preserved
## Open questions
## Follow-ups
```

## Commits (orchestrator only)

Conventional commits: `type(scope): summary`, where type is one of `feat`, `fix`, `refactor`, `test`, `build`, `docs` or `chore`. Add an `Agent-Role: <role>` trailer naming the agent whose work it is.

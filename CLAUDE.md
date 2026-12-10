# TetherBoard

An infinite-canvas thinking board (cards, links, frames, image pins, tags, multiple boards) that ships as **one HTML file** and runs as a **Claude artifact**. It saves boards through the artifact `db` capability (collection `boards`, one document per board) and falls back to `localStorage` outside Claude. Claude collaborates on a board by reading and writing those board documents (`docs/board-format.md`).

## Hard requirements

1. **One file.** The build output is a single self-contained `dist/index.html`: all JS and CSS inlined, no external requests (no CDNs, web fonts or remote images).
2. **Claude artifact.** The page reaches the platform only through `window.claude.use(name)` (`db`, `assets`, `downloads`, `desktop`) and keeps working on `localStorage` when that is absent. The API contract is in `docs/runtime/`.
3. **Compatible data.** Every board document any earlier version saved must load unchanged. DOM ids, class names, storage keys (`tether-boards-v2`, `tether-board-v1`, `tether-view-v2-*`, `tether-last-board`, `tether-img-*`) and db paths (`boards/<id>`) are behaviour, not implementation details. A format change is a feature: it needs the user's approval, keeps old documents loading, and updates `docs/board-format.md` and the schema.

## Status

The v1 single-file app (tag `v1`) has been refactored into typed modules with identical behaviour, and published. Work now is **bug fixes and features**, each approved by the user.

- Known bugs, carried over from v1 and found since: `docs/bugs.md`
- Architecture as built: `docs/architecture/modules.md`
- Board document format (for Claude and other writers): `docs/board-format.md`, schema `docs/schema/board.schema.json`
- Platform API (authoritative): `docs/runtime/`
- History of the refactor (frozen, don't edit): `docs/archive/`

## Layout

```
src/
  main.ts                  boot only
  types/claude.d.ts        window.claude API subset the app uses
  schema/ geometry/ graph/ history/ tidy/ filter/ sync/   pure logic, no DOM
  store/                   the one place shared mutable state lives
  features/<feature>/      DOM + interaction code (cards, links, frames, pins, ...)
  util/                    small DOM, storage, id, text, async and guard helpers
  styles/
tests/
  support/                 fake window.claude runtime and its self-tests
  unit/                    Vitest, snapshot-based for the pure modules
  e2e/                     Playwright scenarios against dist with the fake runtime
  build/                   check:dist and its self-test
docs/                      bugs, architecture, board format and schema, runtime API, archive
.claude/agents/            single-purpose agent definitions
.claude/role-scopes.json   which paths each agent role may change
scripts/                   check-scope, schema generator, static server
```

## Code rules

- TypeScript `strict`. No `any`; take `unknown` at boundaries and narrow. `@ts-expect-error` only with a reason on the same line.
- One concern per module. Pure-logic modules touch no DOM and hold no module-level mutable state. Shared mutable state lives only in `src/store/`.
- Named exports only. File names kebab-case, types PascalCase, functions and variables camelCase, constants UPPER_SNAKE.
- No new runtime dependencies. New dev dependencies need the user's approval (ask the orchestrator).
- Data from the db, imported files or other viewers is never markup: use `textContent`, or escape `& < > " '` before it joins an HTML or SVG string.
- Comments explain why, not what. Keep the intent visible where the code is subtle.
- Formatting is Prettier's job; don't hand-format or reformat code you didn't otherwise change.

## Change rules

- **One task is one bug fix or one feature**, approved by the user before work starts. Anything else you notice goes under **Follow-ups** in the handoff, and a new bug gets the next number in `docs/bugs.md`.
- **Tests first.** A bug fix or feature starts with tests that pin the new behaviour and fail today for that reason only (test-writer for unit, scenario-writer for e2e), then the developer makes them pass.
- **Changing pinned behaviour.** Many tests pin today's behaviour, including v1's bugs (`// v1-quirk:` markers in `src`, `bug N` in test names and comments). A fix changes exactly the tests and snapshots that pinned the old behaviour, and the handoff lists each one. Everything else must keep passing unchanged.
- **Fixing a bug** removes its `v1-quirk` marker and moves its row in `docs/bugs.md` to **Fixed** with the commit.
- Never weaken, skip or delete a test to make a check pass. Escalate instead.
- Keep `docs/architecture/modules.md` and `docs/board-format.md` true to the code: a change that moves a responsibility or changes the format updates them in the same task.

## Checks

Every task must pass the checks before handoff. `npm run check` runs all of them in this order:

1. `typecheck`: `tsc --noEmit`
2. `lint`: ESLint + Prettier check
3. `schema:check`: `docs/schema/board.schema.json` matches `src/schema/types.ts` (`node scripts/schema/generate.mjs --check`)
4. `test:unit`: Vitest
5. `build`: Vite single-file build
6. `check:dist`: exactly one output file, no external URLs in `src`/`href`/`url()`/`import`, size within budget
7. `test:e2e`: Playwright scenarios against `dist`
8. `test:harness`: self-tests of the fake runtime

**Size budget:** `dist/index.html` ≤ 202,810 bytes while minification stays off (`tests/build/check-dist.mjs`). Turning minification on is a user decision; the budget is reviewed then.

**Screenshots:** the screenshot tests compare pixel for pixel, and font rendering differs between machines, so they are compared only in CI, which runs in the Playwright Docker image named in `.github/workflows/check.yml` (locally, `toHaveScreenshot` passes without comparing). Baselines change only for an approved visual change: take the `*-actual.png` files from the `test-results` artifact CI uploads when the check fails, look at the diffs, and copy them over `tests/e2e/__screenshots__/`.

### Test budget (usage quota is limited)

- While iterating, run only the spec or test file you are working on, with a quiet reporter, and keep only the tail of the output: `npx playwright test tests/e2e/<spec> --reporter=line 2>&1 | tail -20`, `npx vitest run <file> 2>&1 | tail -20`. Never read full test listings into context.
- Run `npm run check` once, at the end of the task, with `2>&1 | tail -15`.
- Repeat runs: `--repeat-each=2`, once, on the new or changed specs only. Never on the whole suite.
- Mutation evidence: at most 3 mutants per task, each run only against the spec it targets.
- Reviewers: don't re-run the whole suite if the orchestrator's handoff shows it green; re-run only the changed specs, plus at most 3 mutants of your own.
- Parallel agents: give each its own port with `PW_DIST_PORT`.
- Handoffs are short: one line per spec (count, result), a mutant table, the checks. No per-test listings.

## Agent workflow

- Roles are defined in `.claude/agents/`: developer, test-writer, scenario-writer, reviewer, doc-writer, scaffolder (toolchain and fake runtime). A role may change only the paths that `.claude/role-scopes.json` allows it. `node scripts/check-scope.mjs <role> <base-ref>` enforces this.
- Agents work in their own worktree and **do not commit**. The orchestrator (the main session) runs the checks and the scope check, commits, merges into the development branch and pushes.
- At the start of every task, read this file and every input the task prompt lists.
- Stop and escalate instead of guessing when a check fails for a reason outside your scope, the task needs a file outside your scope, the task needs a new dependency, or the intended behaviour is ambiguous.
- Your final message is the handoff and uses exactly these headings:

```
## Summary
## Files changed
## Checks          (each command and its result)
## Behaviour changed (each test or snapshot changed, and why)
## Open questions
## Follow-ups
```

## Commits (orchestrator only)

Conventional commits: `type(scope): summary`, where type is one of `feat`, `fix`, `refactor`, `test`, `build`, `docs` or `chore`. Add an `Agent-Role: <role>` trailer naming the agent whose work it is. A bug fix names its number: `fix(links): reverse swaps pin anchors too (bug 1)`.

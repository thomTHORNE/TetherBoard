# TetherBoard

An infinite-canvas thinking board (cards, links, frames, image pins, tags, multiple boards) that ships as **one HTML file** and runs as a **Claude artifact**. Boards are saved through the artifact `db` (collection `boards`, one document per board), with a `localStorage` fallback outside Claude. Claude collaborates by reading and writing those documents (`docs/board-format.md`).

## Hard requirements

1. **One file.** The build is a single self-contained `dist/index.html`: JS and CSS inlined, no external requests (no CDNs, web fonts or remote images).
2. **Claude artifact.** The page reaches the platform only through `window.claude.use(name)` (`db`, `assets`, `downloads`, `desktop`) and keeps working on `localStorage` without it. API contract: `docs/runtime/`.
3. **Compatible data.** Every board document any earlier version saved must load unchanged. DOM ids, class names, storage keys (`tether-boards-v2`, `tether-board-v1`, `tether-view-v2-*`, `tether-last-board`, `tether-img-*`, `tether-theme`) and db paths (`boards/<id>`) are behaviour. A format change needs the user's approval, keeps old documents loading, and updates `docs/board-format.md` and the schema.

## Where things are

- `src/`: `main.ts` (boot), `schema/ geometry/ graph/ history/ tidy/ filter/ sync/` (pure logic, no DOM), `store/` (the only shared mutable state), `features/<feature>/` (DOM and interaction), `util/`, `styles/`, `types/claude.d.ts`.
- `tests/unit/` (Vitest, snapshot-based), `tests/e2e/` (Playwright against `dist` with the fake runtime in `tests/support/`), `tests/build/`.
- `docs/bugs.md` (known bugs), `docs/architecture/modules.md` (modules as built), `docs/board-format.md`, `docs/runtime/`.

**Don't read whole:** `**/__snapshots__/**` (megabytes), `docs/archive/**` (frozen refactor history), `docs/architecture/modules.md` (read only the module's section: `grep -n "^###"` it first), `dist/`.

## Code rules

- TypeScript `strict`. No `any`; take `unknown` at boundaries and narrow. `@ts-expect-error` only with a reason on the same line.
- One concern per module. Pure modules touch no DOM and hold no module-level mutable state. Shared mutable state lives only in `src/store/`.
- Named exports only. Files kebab-case, types PascalCase, functions and variables camelCase, constants UPPER_SNAKE.
- No new runtime dependencies. New dev dependencies need the user's approval.
- Data from the db, imported files or other viewers is never markup: use `textContent`, or escape `& < > " '` before it joins an HTML or SVG string.
- Comments explain why, not what. Prettier formats; don't reformat code you didn't otherwise change.

## Workflow

**Light is the default.** Do the task yourself in this session. Never start the agentic workflow (subagents, a reviewer, mutation runs) unless the user's message says **"use agentic workflow"**.

You may *propose* the agentic workflow when there is a concrete reason, for example a change to saving or sync (`src/sync/`, `src/features/persistence/`), to the board format (`src/schema/`), or to bugs 3, 14, 17, 19, 46–48 or 50, where a mistake can lose user data. State the reason in one or two sentences and ask. Continue in light mode unless the user approves; never start it on your own.

### Light workflow: one bug fix or feature per task

1. Read the bug's row in `docs/bugs.md` (or the feature request) and the code it names (`rg "bug <n>" src tests`, `rg v1-quirk src`).
2. Write or change a test so it fails because of the bug, and see it fail. Many tests pin today's behaviour, v1's bugs included: change exactly those that pinned the old behaviour, and nothing else.
3. Make the smallest code change that fixes it. Remove the `// v1-quirk:` marker.
4. Run only the affected test files (see Checks). Never weaken, skip or delete a test to make it pass; ask the user instead.
5. Move the bug's row to **Fixed** in `docs/bugs.md` (with the commit). A new bug you notice gets the next number under **Open, found later**: note it, don't fix it.
6. Commit and push to the session's branch. CI runs the full suite on the push.
7. Open a pull request into `main` (see Pull requests).
8. Reply briefly with the PR link: what behaviour changed, which tests changed, anything noticed but left alone.

Ask the user instead of guessing when the intended behaviour is unclear, a fix needs a format change, or it grows past one module.

## Checks

`npm run check` runs: `typecheck`, `lint` (ESLint + Prettier), `schema:check`, `test:unit`, `build`, `check:dist` (one file, no external URLs, minified, size ≤ 215,000 bytes), `test:e2e`, `test:harness`. CI runs it on every push in Playwright's Docker image.

Locally, keep output short and run only what the change touches:

- `npx vitest run <file> 2>&1 | tail -20`
- `npm run build >/dev/null && npx playwright test tests/e2e/<spec> --reporter=line 2>&1 | tail -20`
- `npm run typecheck && npm run lint 2>&1 | tail -5` before committing.
- Run the whole `npm run check` only when the change touches tooling, the build or many areas.

**Screenshots** are compared only in CI (fonts render differently elsewhere; locally `toHaveScreenshot` passes without comparing). Baselines change only for an approved visual change: copy the `*-actual.png` files from the `test-results` artifact a failing CI run uploads over `tests/e2e/__screenshots__/`, after looking at the diffs.

## Pull requests (mandatory)

Every session that changes the repository ends with an open pull request from its branch into `main`; this is standing permission to open it, in every session and either workflow. Never push to `main` directly, and never merge: the user reviews and merges.

- One PR per branch. If the branch already has an open PR, push to it and update its description instead of opening another.
- Open it with `gh api repos/{owner}/{repo}/pulls -f base=main -f head=<branch> -f title=... -f body=...`. The title follows the commit convention.
- The body says what changed and why, the bug numbers fixed, which tests changed and why, and the local checks run. Then subscribe to the PR's activity and fix CI failures on the branch.

## Commits

Conventional commits: `type(scope): summary` with type `feat`, `fix`, `refactor`, `test`, `build`, `docs` or `chore`. A bug fix names its number: `fix(links): reverse swaps pin anchors too (bug 1)`.

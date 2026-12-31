# TetherBoard

An infinite-canvas thinking board (cards, links, frames, image pins, tags, multiple boards) that ships as **one HTML file** and runs as a **Claude artifact**. Boards are saved through the artifact `db` (collection `boards`, one document per board), with a `localStorage` fallback outside Claude. Claude collaborates by reading those documents and changing them, on a board that may be open through change documents in `boards/<id>/changes` (the change inbox; `docs/board-format.md` §7a).

## Hard requirements

1. **One file.** The build is a single self-contained `dist/index.html`: JS and CSS inlined, no external requests (no CDNs, web fonts or remote images).
2. **Claude artifact.** The page reaches the platform only through `window.claude.use(name)` (`db`, `assets`, `downloads`, `desktop`) and keeps working on `localStorage` without it. API contract: `docs/runtime/`.
3. **Compatible data.** Every board document any earlier version saved must load unchanged. DOM ids (including `claude-guide` and `claude-board-format`, the blocks embedded in the build), class names, storage keys (`tether-boards-v2`, `tether-board-v1`, `tether-view-v2-*`, `tether-last-board`, `tether-img-*`, `tether-theme`, `tether-min-v1-*`, `tether-seen-v1-*`, `tether-lens`, `tether-side`, `tether-group-fold`) and db paths (`boards/<id>`, `groups/<id>`, `crosslinks/<id>`) are behaviour. A format change needs the user's approval, keeps old documents loading, and updates `docs/board-format.md` and the schema.

## Where things are

- Read `docs/claude-guide.md` first: feature map, per-viewer vs board state, recipes.
- `src/`: `main.ts` (boot), `schema/ groups/ crosslinks/ geometry/ graph/ history/ tidy/ filter/ search/ sync/ scanner/` (pure logic, no DOM), `store/` (the only shared mutable state), `features/<feature>/` (DOM and interaction), `util/`, `styles/`, `types/claude.d.ts`.
- `tests/unit/` (Vitest, snapshot-based), `tests/e2e/` (Playwright against `dist` with the fake runtime in `tests/support/`), `tests/build/`.
- Publishing the app to its artifact: `README.md`, Publish.
- `docs/bugs.md` (known bugs), `docs/workflow-map.md` (the workflow each planned feature uses), `docs/architecture/modules.md` (modules as built), `docs/board-format.md`, `docs/runtime/`.

**Don't read whole:** `**/__snapshots__/**` (megabytes), `docs/archive/**` (frozen refactor history), `docs/architecture/modules.md` (read only the module's section: `grep -n "^###"` it first), `dist/`.

## Code rules

- TypeScript `strict`. No `any`; take `unknown` at boundaries and narrow. `@ts-expect-error` only with a reason on the same line.
- One concern per module. Pure modules touch no DOM and hold no module-level mutable state. Shared mutable state lives only in `src/store/`.
- Named exports only. Files kebab-case, types PascalCase, functions and variables camelCase, constants UPPER_SNAKE.
- No new runtime dependencies. New dev dependencies need the user's approval.
- Data from the db, imported files or other viewers is never markup: use `textContent`, or escape `& < > " '` before it joins an HTML or SVG string.
- Comments explain why, not what. Prettier formats; don't reformat code you didn't otherwise change.

## Workflow

Three workflows. **Light is the default.**

| Workflow | Trigger | What runs | Rough cost |
|---|---|---|---|
| Light | none (default) | This session alone, steps below | 1× |
| Medium | "use medium agentic workflow" | Light, plus one read-only `reviewer` agent (at most 3 mutants) before the PR | about 1.5× |
| Full | "use full agentic workflow" | Test writers first, then `developer`, then `reviewer`, with this session orchestrating | about 3–5× |

Medium and full are described in `docs/agentic-workflow.md`.

**Which workflow a task uses**, first match wins:

1. A trigger phrase in the user's message for this task.
2. The task's row in `docs/workflow-map.md`, if its Status is **Agreed**: use that workflow without asking again.
3. Light.

**The workflow map is mandatory for features.** Before development of a feature starts, it has a row in `docs/workflow-map.md`. When a set of features is planned, add a row for each with a recommended workflow and a one-line reason, Status **Proposed**, and ask the user to agree. A row becomes **Agreed** only when the user agrees to it; from then on, use it without prompting. Never start a feature whose row is missing or only Proposed. Bug fixes from `docs/bugs.md` need no row and run light, unless the map lists them or the user says otherwise.

Recommend, and you may *propose* for a bug fix, a heavier workflow only for a concrete reason: a change to saving or sync (`src/sync/`, `src/features/persistence/`), to the board format (`src/schema/`), to anything that writes into saved boards, or to bugs 3, 14, 17, 19, 46–48 or 50, where a mistake can lose user data. State the reason in one or two sentences. Never start medium or full on your own: an Agreed row or a trigger phrase is the user's approval. If a light task turns out to touch those areas, stop and propose a heavier one.

### Design pass: every feature with a mockup

A feature with an approved mockup gets a dedicated design pass before its pull request, whatever its workflow (light, medium or full). The written spec says what a feature does; the mockup says how it looks, and the build follows the mockup.

1. Read the mockup's markup and copy its values (sizes, spacing, colours, weights, wording) into the CSS, mapped to the theme's tokens. Don't reinterpret them from the spec.
2. Render the mockup's states in the built app at the mockup's size, light and dark, and put each next to its mockup.
3. Fix every difference, or list it in the PR body with the user's decision to keep it.
4. Attach the side-by-side screenshots to the PR (or a private comparison page). The feature isn't done until this pass is clean.

### Light workflow: one bug fix or feature per task

1. Read the bug's row in `docs/bugs.md` (or the feature request) and the code it names (`rg "bug <n>" src tests`, `rg v1-quirk src`).
2. Write or change a test so it fails because of the bug, and see it fail. Many tests pin today's behaviour, v1's bugs included: change exactly those that pinned the old behaviour, and nothing else.
3. Make the smallest code change that fixes it. Remove the `// v1-quirk:` marker.
4. Run only the affected test files (see Checks). Never weaken, skip or delete a test to make it pass; ask the user instead.
5. Move the bug's row to **Fixed** in `docs/bugs.md` (with the commit). A new bug you notice gets the next number under **Open, found later**: note it, don't fix it.
6. Commit and push to the session's branch. CI runs the full suite once the branch has a pull request, then on each push to it.
7. Open a pull request into `main` (see Pull requests).
8. Reply briefly with the PR link: what behaviour changed, which tests changed, anything noticed but left alone.

Ask the user instead of guessing when the intended behaviour is unclear, a fix needs a format change, or it grows past one module.

## Checks

`npm run check` runs: `typecheck`, `lint` (ESLint + Prettier), `schema:check`, `test:unit`, `build`, `check:dist` (one file, no external URLs, the embedded guide and data contract, minified; it prints the size, which every pull request reports), `test:harness` (these are `npm run check:fast`), then `test:e2e`. CI runs the same on every pull request and on `main`, in Playwright's Docker image: `check:fast` in one job and `test:e2e` split over four. A new push to a pull request cancels its older run.

Locally, keep output short and run only what the change touches:

- `npx vitest run <file> 2>&1 | tail -20`
- `npm run build >/dev/null && npx playwright test tests/e2e/<spec> --reporter=line 2>&1 | tail -20`
- `npm run typecheck && npm run lint 2>&1 | tail -5` before committing.
- Run the whole `npm run check` only when the change touches tooling, the build or many areas.

**Screenshots** are compared only in CI (fonts render differently elsewhere; locally `toHaveScreenshot` passes without comparing). Baselines change only for an approved visual change: copy the `*-actual.png` files from the `test-results-<shard>` artifacts a failing CI run uploads over `tests/e2e/__screenshots__/`, after looking at the diffs.

## Pull requests (mandatory)

Every session that changes the repository ends with an open pull request from its branch into `main`; this is standing permission to open it, in every session and every workflow. Never push to `main` directly, and never merge: the user reviews and merges.

- **Tell the user every time you change branch**, in the reply where it happens: the old branch, the new one and why. This includes creating a branch and going back to an earlier one.
- One PR per branch. If the branch already has an open PR, push to it and update its description instead of opening another.
- Open it with `gh api repos/{owner}/{repo}/pulls -f base=main -f head=<branch> -f title=... -f body=...`. The title follows the commit convention.
- The body says what changed and why, the bug numbers fixed, which tests changed and why, the local checks run, and the workflow used (with the reviewer's verdict for medium and full). Then subscribe to the PR's activity and fix CI failures on the branch.

## Commits

Conventional commits: `type(scope): summary` with type `feat`, `fix`, `refactor`, `test`, `build`, `docs` or `chore`. A bug fix names its number: `fix(links): reverse swaps pin anchors too (bug 1)`.

# Refactor plan: v1 single file → typed modules, still one file

**Goal:** make TetherBoard maintainable (modules, TypeScript, tests) without changing what users get: one self-contained HTML file that runs as a Claude artifact, behaving exactly like v1.

**How quality stays high and consistent**

1. **Automated checks decide, not agent judgement.** Every task passes the same checks (`CLAUDE.md` → Checks) before it merges.
2. **No agent grades its own work.** Tests come from one agent, the code from another, the review from a third.
3. **Every agent reads the same rules.** `CLAUDE.md` plus one definition per role in `.claude/agents/`, with model and effort pinned per role.
4. **Scope is enforced, not just requested.** `.claude/role-scopes.json` lists what each role may change; `scripts/check-scope.mjs` fails the task otherwise.

## The oracle: v1 stays frozen

`reference/v1.html` is committed once and never edited (`scripts/verify-reference.mjs` checks its SHA-256). Everything is tested for parity against it:

- **Differential unit tests.** `tests/support/` loads v1's internal functions out of the reference file, in a sandboxed DOM, and exposes them to tests. Each new module must return the same output as v1 for the same inputs: hand-picked cases plus a few hundred generated ones.
- **End-to-end parity.** Playwright runs the same scenarios against `reference/v1.html` and `dist/index.html`, both with the same fake `window.claude`. The saved board JSON must match exactly; screenshots must match within a tolerance.

## Roles

| Role | Changes | Does | Never does |
|---|---|---|---|
| **Orchestrator** (main session) | git: commits, merges, pushes; `docs/progress.md` | Orders the work, writes task prompts, starts agents, runs checks and scope checks, commits and merges | Writes feature code |
| **Scaffolder** | build config, `src/` (initial move), `scripts/`, `tests/build/` | Vite + TS + single-file build, Vitest, Playwright, ESLint/Prettier, `npm run check`, CI; moves v1 into `src/` unchanged | Changes behaviour |
| **Cartographer** | `docs/architecture/` | Maps v1: every function's reads/writes of shared state, DOM ids and calls; proposes module boundaries and extraction order | Edits code |
| **Harness builder** | `tests/support/`, `src/types/claude.d.ts` | Types the `window.claude` subset; builds the fake runtime and the v1 oracle loader | Edits app logic |
| **Scenario writer** | `tests/e2e/` | Parity scenarios that pass against v1 first | Edits `src/` |
| **Test writer** | `tests/unit/` | Differential and unit tests for one module, before it exists | Edits `src/` |
| **Extractor** | `src/` | Moves one module into strict TS, wires it in, deletes the old code; makes the existing tests pass | Edits tests, changes behaviour |
| **Reviewer** | nothing | Reviews one change against `CLAUDE.md` and the checklist in its definition | Fixes code |
| **Doc writer** | `docs/` (except plan, progress, architecture, runtime), `README.md` | Board-format doc for Claude, JSON Schema generated from the types | Edits code |

## How a task runs

1. The orchestrator writes the task prompt from the template below and starts the agent in its own worktree.
2. The agent works, runs the checks, and ends with the handoff format from `CLAUDE.md`. It does not commit.
3. The orchestrator runs `node scripts/check-scope.mjs <role> <base>` and `npm run check` in the agent's worktree.
4. For `src/` changes, a Reviewer reviews the diff. Findings go back to the same role; at most 2 rounds, then the orchestrator escalates to the user.
5. The orchestrator commits (conventional commit + `Agent-Role` trailer), merges into the development branch, pushes, and logs the result in `docs/progress.md`.

**Task prompt template**

```
Role: <role>      Phase: <n>      Task: <one line>
Base: <commit>
Inputs to read first: CLAUDE.md, docs/archive/refactor-plan.md §Phase <n>, <specific files / map sections>
Deliverable: <exact files or behaviour>
Done when: npm run check passes (or the phase's subset), scope check passes, <task-specific criteria>
Out of scope: <explicitly excluded things likely to tempt>
```

## Phases

### Phase 0: baseline (orchestrator) ✅ when committed

`reference/v1.html` + checksum, `CLAUDE.md`, this plan, `docs/progress.md`, `docs/runtime/`, role scopes, agent definitions, `check-scope` and `verify-reference` scripts.
➜ **Checkpoint: the user approves the rules (`CLAUDE.md`) and roles.**

### Phase 1: foundation (three agents in parallel; no shared files)

- **Scaffolder:** tooling, `npm run check`, CI workflow, and the as-is move: v1's CSS, HTML body and script into `src/` so the build behaves exactly like v1. Legacy JS stays `.js` with type checking off. Adds `tests/build/` checks that `dist/` is a single file with no external URLs and within budget.
- **Cartographer:** `docs/archive/v1-map.md` (functions × state × DOM ids × capability calls) and `docs/architecture/modules.md` (proposed modules, their public APIs, and extraction order with reasons).
- **Harness builder:** `src/types/claude.d.ts`; `tests/support/fake-claude` (injectable into a page via Playwright `addInitScript`, controllable from tests); `tests/support/v1-oracle` (Node-side loader exposing v1's internal functions and state); self-tests for both.

The Harness builder needs the Scaffolder's toolchain to run its self-tests; it starts at the same time, and its self-tests are run once the scaffold is merged.
➜ **Checkpoint: the user approves the module map and extraction order.**

### Phase 2: safety net

**Scenario writer:** parity scenarios covering boot (db mode, local mode, migration from the old `tether-board-v1` key), cards, links (sides, labels, direction, pins), frames, image cards and pins, tags and type tags, filters, tidy + undo tidy, undo/redo, multiple boards (create, rename, delete, switch), remote updates arriving while editing, read-only mode, save errors, export/import.
➜ **Gate: every scenario passes against v1 and against the as-is `dist/`. Nothing is extracted before this.**

### Phase 3: pure logic, one module at a time

Proposed order (the Cartographer's map can change it): `schema` → `geometry` → `history` → `tidy` → `filter` → `sync`.

For each module: **Test writer** (tests fail: module missing) → **Extractor** (tests pass, checks green) → **Reviewer** → orchestrator merges.
Overlap: the Test writer prepares module N+1 while the Extractor works on module N. Extractions run one at a time because they all edit the same legacy file.

### Phase 4: features

Extractor first creates `src/store/` (typed state; sync modes as a union type), then splits out cards, links, frames, pins, the board panel, import/export and desktop. Same loop as Phase 3, with e2e parity as the main safety net. As the legacy file empties, everything becomes `.ts`.

### Phase 5: finish

- Turn off `allowJs`; delete the legacy file.
- **Doc writer:** `docs/board-format.md` (how Claude reads and writes boards safely) and a JSON Schema generated from the types.
- **Reviewer:** one whole-codebase pass.
- Final parity run; the orchestrator compares the build with the currently published artifact.
➜ **Checkpoint: the user approves before the new version is published to the artifact.**

## Escalation

An agent stops and reports instead of guessing when: a check fails for a reason outside its scope, it needs a file outside its scope, it needs a new dependency, or v1's behaviour is ambiguous. The orchestrator resolves it or asks the user. Decisions are logged in `docs/progress.md`.

## Cost

About 25–35 agent runs. Phases 0–2 are fixed; each Phase 3/4 module costs 3–4 runs (tests, extraction, review, sometimes a fix round).

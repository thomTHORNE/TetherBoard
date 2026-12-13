# Agentic workflows: medium and full

Two workflows use agents. A task uses one only when the user's message says **"use medium agentic workflow"** or **"use full agentic workflow"**, or when its row in `docs/workflow-map.md` is Agreed with that workflow (see `CLAUDE.md`, Workflow). Otherwise it runs in the light workflow, in one session, with no agents.

| | Medium | Full |
|---|---|---|
| Tests written by | this session | `test-writer` / `scenario-writer`, before the code |
| Code written by | this session | `developer` |
| Review | `reviewer`, at most 3 mutants | `reviewer`, at most 3 mutants |
| Scope check | not needed (one author) | per role |
| Use for | changes that write into saved boards, where a second reader and proof that the tests bite pay off | board format, saving and sync, where tests written apart from the code also guard against a misread requirement |

## Medium workflow

1. Follow the light workflow (`CLAUDE.md`) up to and including the passing tests, without committing.
2. Run `npm run check` once (`2>&1 | tail -15`), so the reviewer can trust the suite is green, then write a handoff in the format below (Handoff), as the author.
3. Start one `reviewer` agent on the diff against the base commit, with the task as the user gave it and the handoff. It reviews read-only and runs at most 3 mutants.
4. Fix what it reports, then send it the fixes to review again. Stop at APPROVE, or after two fix rounds: then report the open findings to the user instead of looping.
5. Commit, push and open or update the pull request (`CLAUDE.md`, Pull requests). Put the reviewer's verdict and mutant table in the PR body.

## Design pass

A feature with an approved mockup gets the design pass in `CLAUDE.md` (Design pass) in every workflow. In medium and full it runs after the tests pass and before the reviewer: this session renders the states, compares them with the mockup and fixes the differences, and the reviewer also checks the side-by-side screenshots against the mockup.

## Roles

Defined in `.claude/agents/`. A role may change only the paths `.claude/role-scopes.json` allows it; `node scripts/check-scope.mjs <role> <base-ref>` enforces this.

| Role | Does |
|---|---|
| test-writer | Unit tests that pin the new behaviour and fail today |
| scenario-writer | Playwright scenarios that pin the new behaviour and fail today |
| developer | The change in `src/`, making those tests pass |
| reviewer | Read-only review of the diff, with at most 3 mutants |
| doc-writer | `docs/board-format.md`, the schema, the README |
| scaffolder | Toolchain, CI, the fake runtime in `tests/support/`, `src/types/claude.d.ts` |

## Full workflow (this session orchestrates)

1. Tests first: test-writer and/or scenario-writer, in a worktree.
2. developer, in a worktree, starting from the tests.
3. reviewer on the combined diff. Fix rounds until APPROVE.
4. The orchestrator runs the scope check and `npm run check`, commits with an `Agent-Role: <role>` trailer, pushes, and opens or updates the pull request into `main` (`CLAUDE.md`, Pull requests).

Run agents one at a time. Agents work in their own worktree and **do not commit**. Give each Playwright run its own port with `PW_DIST_PORT` when agents could overlap.

Stop and escalate instead of guessing when a check fails for a reason outside your scope, the task needs a file outside your scope, the task needs a new dependency, or the intended behaviour is ambiguous.

## Test budget

- While iterating, run only the file you are working on, with a quiet reporter, and keep only the tail (`2>&1 | tail -20`). Never read full test listings into context.
- `npm run check` once, at the end, with `2>&1 | tail -15`.
- `--repeat-each=2` once, on new or changed specs only.
- Mutants: at most 3 per task, each run only against the spec it targets.
- Reviewers don't re-run the whole suite if the handoff shows it green; they re-run only the changed specs.

## Handoff

An agent's final message (and, in medium, the author's handoff to the reviewer) uses exactly these headings, kept short (one line per spec, a mutant table, the checks; no per-test listings):

```
## Summary
## Files changed
## Checks          (each command and its result)
## Behaviour changed (each test or snapshot changed, and why)
## Open questions
## Follow-ups
```

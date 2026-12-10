# Agentic workflow

Used **only** when the user's message says "use agentic workflow" (see `CLAUDE.md`, Workflow). Otherwise a task runs in the light workflow, in one session, with no agents.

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

## Loop (the main session is the orchestrator)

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

An agent's final message uses exactly these headings, kept short (one line per spec, a mutant table, the checks; no per-test listings):

```
## Summary
## Files changed
## Checks          (each command and its result)
## Behaviour changed (each test or snapshot changed, and why)
## Open questions
## Follow-ups
```

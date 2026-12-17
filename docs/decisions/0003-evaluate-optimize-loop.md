# 0003. Stop the review-and-fix loop on progress, not on a fixed round count

Status: accepted · Date: 2026-12-17 · Amended 2026-12-17 after feature 2

## Context
Every feature goes through an evaluator-optimizer loop: reviewers evaluate, the owning agent
fixes, repeat. A fixed count (2 rounds, 5 rounds) is arbitrary. After the real bugs are
fixed, AI reviewers keep finding something (style opinions, objections to the last fix),
and the fixer may change it back. Extra rounds then cost tokens and can make code worse.

## Decision
Implemented in `.claude/workflows/evaluate-optimize.js`:
1. Scripted checks (lint, typecheck, tests) run every round on a cheap model.
2. Findings are **blocking** (must name a file and a failure scenario, otherwise downgraded
   to a nit), **needs-decision** (never auto-fixed; goes to the user) or **nit** (listed only).
   Tests that failed in `build-feature`'s Tests step arrive as blocking findings for round 1.
3. Round 1 runs every reviewer that applies. Later rounds re-run only reviewers whose area
   the fixes touched, or that reported blocking findings, and they confirm fixes first. A
   reviewer that says its own finding is not fixed keeps it blocking.
4. Each blocking finding goes to the agent that owns the code: a failing check to the owner
   of the file's folder (a failing test means the code is wrong until shown otherwise), a
   reviewer's finding to the owner it names.
5. Reviewers are read-only, and the loop checks it. It starts only from a clean tree. After
   every review round, any changed file is a blocking finding for its owner, who keeps or
   undoes the change before the round's commit. Commits run `.claude/scripts/workflow-git.mjs`.
6. Stop when nothing blocking remains (clean), when a round makes no progress or a fixed
   problem comes back (stuck, goes to the user), or at a safety cap of 4 rounds. Files
   changed during review do not count as progress or its lack. The loop never ends with
   uncommitted changes: on stuck or cap, such files are committed on their own and named in
   the report.

## Trade-offs
More rounds would occasionally catch one more issue, at a high token cost and a real risk
of churn. Stuck runs come to the user, who decides faster than another round would.

A read-only test reviewer costs a round when tests are missing (review, then test-engineer
writes them, then a re-check). Before, the reviewer wrote them in place, and nothing checked
them before the loop ended. The tree check costs one cheap agent per round.

## Evidence
The stop rules were dry-run with fake agents (clean, fix-then-clean, stuck, downgrade, cap,
came-back, build needing a decision) before first use. After features 1 and 2, the changes
above were dry-run in 40 cases (`docs/ai-workflow.md`, Session 3). Real run counts go in
`docs/ai-workflow.md`.

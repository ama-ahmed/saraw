# 0003. Stop the review-and-fix loop on progress, not on a fixed round count

Status: accepted · Date: 2026-12-17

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
3. Round 1 runs every reviewer that applies. Later rounds re-run only reviewers whose area
   the fixes touched, or that reported blocking findings, and they confirm fixes first.
4. Stop when nothing blocking remains (clean), when a round makes no progress or a fixed
   problem comes back (stuck, goes to the user), or at a safety cap of 4 rounds.

## Trade-offs
More rounds would occasionally catch one more issue, at a high token cost and a real risk
of churn. Stuck runs come to the user, who decides faster than another round would.

## Evidence
The stop rules were dry-run with fake agents (clean, fix-then-clean, stuck, downgrade, cap,
came-back, build needing a decision) before first use. Real run counts go in
`docs/ai-workflow.md`.

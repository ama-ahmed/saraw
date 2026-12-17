# 0005. Orchestrate with subagents for steps that need approval, and a workflow for build + evaluate

Status: accepted · Date: 2026-12-17

## Context
Work is split across specialist agents (`.claude/agents/`): contract, backend, frontend,
code review, UI review, tests, scripted checks. Something has to run them in order.

## Options
- A. The main session starts subagents step by step (model-driven, interactive).
- B. A committed workflow script runs the steps as code (deterministic, in the background).
- C. One session per role that the user opens and steers.

## Decision
A for the steps that need the user (spec, contract, final review), and B for the stretch
with no approval in between: `build-feature` (backend and frontend in parallel) followed by
`evaluate-optimize` (see 0003). The scripts call the same agent definitions.

Git steps in the workflows (commits, and the tree check after each review round) run a
committed script, `.claude/scripts/workflow-git.mjs`, through a small agent: a workflow script
cannot run commands itself. The script writes the commit message and its co-author line,
because twice an agent given the full `git commit` command replaced that line with its own.

## Why
- A workflow runs to completion in the background and cannot stop to ask; the approvals
  therefore sit before and after it.
- Build and evaluate are identical for every feature, so code is better than judgment there:
  routing by changed paths is fixed, no agent decides to skip tests.
- The scripts are committed, so the process itself is reviewable.

## Models per role (cost control)
| Role | Model | Effort |
|---|---|---|
| Orchestrator (main session) | Opus | session default |
| contract-agent | Opus | high |
| backend-agent, frontend-agent | Sonnet | medium |
| code-reviewer | Opus in round 1 (fresh eyes, different model than builders), Sonnet for re-checks | high |
| ui-reviewer, test-reviewer (read-only), test-engineer (writes tests) | Sonnet | medium |
| checks-runner, task ticks, commits, git status | Haiku | low |

Other cost controls: reviewers that do not apply are skipped, later rounds are smaller,
the UI reviewer is skipped when no UI changed.

## Trade-offs
C gives the user the most control but the most coordination work. Pure A is cheaper per
feature but less repeatable. Typical cost per feature: about 12-20 agents, a few of them
cheap Haiku steps (ticks, commits, git status); worst case at the round cap about 40.

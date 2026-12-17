# Mini Trading App

A small trading app: a live stock list over a socket, a stock detail page with a history
chart, and a watchlist. Prices are simulated.

> Status: setup done. Features are being built one OpenSpec change at a time:
> market data stream, stock list, stock detail with chart, watchlist, hardening.

## Run it

Requirements: Node 22.20 or newer, pnpm 10.

```bash
pnpm install
pnpm dev        # server on :8080, web on :5173
pnpm check      # lint, typecheck, tests
```

## How it was built

This repo was built with Claude Code as a team of agents, and the setup is committed so you
can see how:

- **[AI workflow](docs/ai-workflow.md)**: the flow per feature and a log of every run.
- **[Decisions](docs/decisions/README.md)**: each real choice with its trade-offs.
- **[Skills](docs/ai-setup/skills.md)**: which skills we use, how we found and vetted them,
  and the ones we wrote.
- **[Permissions and hooks](docs/ai-setup/permissions.md)**: the guardrails.
- `CLAUDE.md`, `.claude/agents/`, `.claude/workflows/`, `openspec/`: the setup itself.

## Repository layout

```
apps/server         Fastify: price simulator, REST, price socket
apps/web            Vite + React 19 + TypeScript
packages/contracts  zod schemas shared by both apps
openspec/           specs and changes
docs/               decisions, AI setup, workflow log
.claude/            agents, workflows, skills, hooks
```

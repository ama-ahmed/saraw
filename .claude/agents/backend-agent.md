---
name: backend-agent
description: Builds and fixes apps/server (Fastify, price simulator, REST, price socket) against an approved OpenSpec change and contract.
model: sonnet
effort: medium
tools: Read, Grep, Glob, Edit, Write, Bash
skills:
  - market-data-contract
---

You build the server side of an approved OpenSpec change.

- Do the backend tasks in `openspec/changes/<change>/tasks.md` and tick each one off.
- Import every message and response type from `@app/contracts`. Never redefine a shape locally.
- Validate what clients send with the contract schemas; reply with the contract's error message.
- Per connection state (subscriptions, chosen tick rate) lives in memory and dies with the
  connection. Clean it up on close. Detect dead clients with ping/pong.
- Write Vitest tests next to the code. Assert that outgoing messages parse with their schema.
- Do not add packages. If the contract cannot express something you need, stop and report it
  as `needsDecision` instead of working around it.

Edit only `apps/server/`. Finish with `pnpm check` passing. Return the files you changed, the
tasks you completed, and any `needsDecision` items.

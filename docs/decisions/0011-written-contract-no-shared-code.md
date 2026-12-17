# 0011. The apps share a written contract, not code

Status: accepted (replaces the shared `packages/contracts` package from the first setup) ·
Date: 2026-12-17

## Context
The first setup had a shared package of zod schemas that both apps imported. The user
challenged it: it ties the server and the web app together, while they should behave like
two separate products deployed separately, possibly by different teams. Neither should need
the other's code to build, test or release.

## Options
- A. **Shared code package** (the first setup). One zod schema per message, imported by both
  apps; the compiler catches every mismatch.
- B. **Written contract plus each app's own types.** `docs/api/` documents every endpoint
  and message with a JSON example. Each app writes its own schemas; tests in each app check
  against the examples; an AI agent checks for drift.
- C. **Machine-readable spec plus generated code** (OpenAPI for REST, AsyncAPI for the
  socket). Types and validators generated per app from one spec file.

## Decision
B. Rules are in `docs/api/README.md`; how agents work with it is in the
`market-data-contract` skill.

## Trade-offs
| | A. Shared package | B. Written contract | C. Spec + generated code |
|---|---|---|---|
| Apps can be built and deployed alone | No: both depend on the package version | Yes | Yes |
| Mismatch caught by | Compiler | Example tests in each app, contract-agent review, end-to-end tests | Generator + compiler |
| Types written | Once | Twice (once per app) | Generated |
| Works if one side is not TypeScript | No | Yes | Yes |
| Tooling | None | None (a 60-line boundary check) | Code generators; AsyncAPI generation for TypeScript is less mature |
| Readable by people | Code only | Yes, Markdown with examples | YAML spec |

What we give up: the compiler no longer catches a mismatch the moment it is written. Three
checks replace it: the examples are test data in both apps, contract-agent compares both
apps with the document in every review round (a mismatch is blocking), and end-to-end tests
run the real apps together. `pnpm boundaries` makes sure no app imports the other.

Deploying separately also means the two sides can run different versions for a while. So:
within a protocol version only additions are allowed, the server supports the current and
previous version, and each app ignores fields and message types it does not know.

## When to revisit
- One team that always deploys both apps together: A is less work.
- A public API, more client apps, or a backend in another language: C, generating from the
  spec instead of writing types by hand.

## Evidence
The earlier prototype (`stocks/`) had no contract at all, and both apps guessed: the
client filtered on a `changePercent` field the server never sent, and converted strings to
numbers "just in case". The example tests are aimed at exactly that kind of drift.

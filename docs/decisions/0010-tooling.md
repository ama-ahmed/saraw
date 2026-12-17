# 0010. Tooling: pnpm workspaces, TypeScript 7, Biome, Vitest

Status: accepted · Date: 2026-12-17

- **pnpm workspaces** (`apps/web`, `apps/server`): pnpm was already installed, so nothing
  new on the machine. The workspace shares only development tools (Biome, TypeScript
  settings, Vitest); the apps share no code and are deployed separately (see 0011).
- **TypeScript 7** (current release), strict, with `noUncheckedIndexedAccess`.
- **Biome** instead of ESLint + Prettier: one fast tool for format and lint, fast enough to
  run after every file an agent edits (a hook does this). It covers the React hook rules we
  rely on (exhaustive dependencies, hooks at top level). Markdown is excluded because Biome
  would rewrite the YAML headers of agent and skill files.
- **Vitest** for unit tests and example (contract) tests across the workspace; **Playwright** for end-to-end,
  accessibility and performance specs, added with the first UI feature.
- `@types/node` follows the Node version we run (22), not the newest types.

# Skills in this project

All skills live in this repo (`.claude/skills/`, plus OpenSpec's in `.agents/skills/`). Nothing
is installed for the user account or the machine. External skills are pinned to a source
commit in `skills-lock.json`.

## How we find and vet skills

1. Start from what an agent needs, not from a catalog.
2. Look at official sources first (`anthropics/skills`, `vercel-labs/agent-skills`, vendor
   repos such as `shadcn-ui/ui`), then the skills.sh leaderboard, then
   `pnpm skills find <keyword>` (what the `find-skills` skill does).
3. Vet before installing: publisher, stars or installs, last update, license; read
   `SKILL.md` and every file it ships, especially scripts, `` !`command` `` lines (they run
   when the skill loads) and `allowed-tools` (pre-approved commands); runtime downloads; fit
   with our stack; size (a preloaded skill costs tokens every run); overlap with other skills.
4. Install into the project only: `pnpm skills add <repo> --skill <name> -a claude-code`
   (telemetry off, never `-g`). Only the orchestrator looks for skills, and every new one
   needs the user's approval.
5. Record it below.

## Installed from outside

| Skill | Source @ commit | Used by | What we checked |
|---|---|---|---|
| `find-skills` | vercel-labs/skills @ `97dc068` (MIT) | Orchestrator | 140 lines, no scripts. Its instructions install with `-g -y` (global, no prompt); our hook blocks `-g`, CLAUDE.md rule 4 overrides it. |
| `vercel-react-best-practices` | vercel-labs/agent-skills @ `18e8440` (MIT) | frontend-agent, code-reviewer (preloaded) | 149-line SKILL.md, rules in separate files read on demand, no scripts. Next.js-only rules skipped. |
| `web-design-guidelines` | vercel-labs/agent-skills @ `18e8440` | ui-reviewer (preloaded) | Rules bundled at a fixed upstream commit; the skill says not to fetch rules from the network. |
| `frontend-design` | anthropics/skills @ `c82f95b` (Apache-2.0) | frontend-agent (design step), ui-reviewer | 71 lines, no scripts. |
| `skill-creator` | anthropics/skills @ `c82f95b` | Orchestrator, when writing or testing our own skills | Python scripts start nested `claude -p` runs (spend tokens) and an eval viewer on 127.0.0.1 that stops whatever process holds its port. Run only on request, never on ports 5173 or 8080. |
| `shadcn` | shadcn-ui/ui @ `a934a52` (official) | frontend-agent (loads automatically) | **Patched locally**, see below. |
| `openspec*` (7) | `openspec init --scope project` (@fission-ai/openspec 2.4.1) | Orchestrator, contract-agent | Call the `openspec` CLI; CLAUDE.md says to run it as `pnpm -s openspec`. |

### Local patch: `shadcn`

Upstream, the skill runs `npx shadcn@latest info --json` every time it loads and pre-approves
`npx`/`pnpm dlx`/`bunx` `shadcn@latest` commands. `@latest` means an unpinned download of
whatever version is newest. We changed three lines in `SKILL.md`:
- removed `allowed-tools` (shadcn commands ask for permission like any other),
- the load-time command runs the pinned dev dependency: `pnpm --filter @app/web exec shadcn info --json`,
- a note tells the agent to use that form wherever the skill shows `shadcn@latest`.

`pnpm skills check` reports this skill as modified; that is expected. After a
`skills update`, re-apply the patch.

## Considered and skipped

| Skill | Why not |
|---|---|
| `webapp-testing` (anthropics) | Built on Python Playwright and `pip`; our stack is TypeScript. Replaced by our `e2e-testing`. |
| TanStack Query skills | Only community copies, quality varies, no official one found. |
| `performance`, `accessibility` (addyosmani/web-quality-skills) | `performance` targets page load; our problem is redraw speed, covered by the React skill. `accessibility` (464 lines) overlaps `web-design-guidelines` plus axe tests. Revisit if UI reviews turn out thin. |
| `vercel-composition-patterns` | Useful, not needed at this size. |

## Written for this project

| Skill | Used by | Purpose |
|---|---|---|
| `market-data-contract` | contract, backend, frontend agents, code-reviewer | How the apps agree on data without sharing code: the written contract in `docs/api`, each app's own types, validation at the boundary, example tests, compatibility rules. |
| `live-data-ui` | frontend-agent, code-reviewer | One socket, quote store, per-symbol subscriptions, render per frame, flashes, failure handling. |
| `e2e-testing` | test-engineer, test-reviewer, ui-reviewer | Test layers, Playwright inside the project, screenshots, axe, performance spec. |
| `decision-record` | everyone | When and how to write a decision note. |

## Which agent preloads what

A skill in an agent's `skills:` list is loaded in full at startup; others load only when
needed. Skills from a personal claude.ai account may still appear in sessions; CLAUDE.md
rule 5 tells agents to use only this project's skills.

| Agent | Preloaded | When needed |
|---|---|---|
| Orchestrator | none | find-skills, openspec*, decision-record, skill-creator |
| contract-agent | market-data-contract, openspec | none |
| backend-agent | market-data-contract | none |
| frontend-agent | vercel-react-best-practices, live-data-ui, market-data-contract | shadcn, frontend-design |
| code-reviewer | vercel-react-best-practices, live-data-ui, market-data-contract | none |
| ui-reviewer | web-design-guidelines, frontend-design | e2e-testing |
| test-engineer | e2e-testing | market-data-contract |
| test-reviewer | e2e-testing | market-data-contract |
| checks-runner | none | none |

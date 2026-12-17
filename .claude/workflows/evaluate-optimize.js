export const meta = {
  name: 'evaluate-optimize',
  description:
    'Evaluate a change with scripted checks and routed read-only reviewers, fix blocking findings, repeat until clean, stuck or 4 rounds',
  whenToUse:
    'Called by build-feature after a build, or on its own on a feature branch after a manual fix is committed (it refuses to start with uncommitted changes). Args: { change, changed: [files], noUi?: boolean, findings?: [blocking findings from the build] }.',
  phases: [{ title: 'Round 1' }, { title: 'Round 2' }, { title: 'Round 3' }, { title: 'Round 4' }],
};

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
// A safety cap, not a target. The loop normally stops earlier: when nothing blocking is
// left, or when a round makes no progress (see docs/decisions/0003-evaluate-optimize-loop.md).
const MAX_ROUNDS = 4;

const change = args?.change;
if (!change) throw new Error('evaluate-optimize needs args.change (the OpenSpec change name)');
const noUi = Boolean(args?.noUi);

// ---------------------------------------------------------------------------
// Output schemas (agents must return exactly this shape)
// ---------------------------------------------------------------------------
const OWNERS = ['backend-agent', 'frontend-agent', 'contract-agent', 'test-engineer'];
const OWNER = { type: 'string', enum: OWNERS };

const CHECKS = {
  type: 'object',
  properties: {
    failures: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          check: { type: 'string' },
          file: { type: 'string' },
          line: { type: 'integer' },
          output: { type: 'string' },
        },
        required: ['check', 'output'],
      },
    },
  },
  required: ['failures'],
};

const FINDINGS = {
  type: 'object',
  properties: {
    previous: {
      type: 'array',
      items: {
        type: 'object',
        properties: { title: { type: 'string' }, fixed: { type: 'boolean' } },
        required: ['title', 'fixed'],
      },
    },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['blocking', 'needs-decision', 'nit'] },
          title: { type: 'string' },
          file: { type: 'string' },
          line: { type: 'integer' },
          scenario: { type: 'string' },
          owner: OWNER,
        },
        required: ['kind', 'title', 'scenario'],
      },
    },
  },
  required: ['findings'],
};

const FIXED = {
  type: 'object',
  properties: {
    files: { type: 'array', items: { type: 'string' } },
    fixed: { type: 'array', items: { type: 'string' } },
    notFixed: { type: 'array', items: { type: 'string' } },
  },
  required: ['files', 'fixed', 'notFixed'],
};

// What .claude/scripts/workflow-git.mjs prints.
const TREE = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    branch: { type: 'string' },
    commit: { type: 'string' },
    error: { type: 'string' },
    changed: {
      type: 'array',
      items: {
        type: 'object',
        properties: { path: { type: 'string' }, hash: { type: 'string' } },
        required: ['path', 'hash'],
      },
    },
    root: { type: 'string' },
  },
  required: ['ok', 'commit', 'error', 'changed', 'root'],
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
// Who fixes a finding about a repo-relative file. A finding about a test file (a missing or
// wrong test) goes to test-engineer. null when no builder owns the file: see owned().
function ownerOf(file) {
  const f = file || '';
  if (/^e2e\//.test(f) || /\.test\.tsx?$/.test(f)) return 'test-engineer';
  return folderOwner(f);
}

// Who fixes a failing scripted check: the owner of the folder. A failing unit test means the
// code is wrong until shown otherwise, so it goes to the app's builder, not to test-engineer
// (who may not change app code). null when no builder owns the file: see owned().
function folderOwner(file) {
  const f = file || '';
  if (/^e2e\//.test(f)) return 'test-engineer';
  if (/^apps\/server\//.test(f)) return 'backend-agent';
  if (/^apps\/web\//.test(f)) return 'frontend-agent';
  if (/^(docs\/api|openspec)\//.test(f)) return 'contract-agent';
  return null;
}

// Who gets a finding whose file no builder owns: a root config file, scripts/, a path the
// workflow could not place. The finding says so and the log names it, so it is never a
// silent guess (see owned()).
const FALLBACK_OWNER = 'frontend-agent';

function keyOf(f) {
  return `${f.file || ''}::${String(f.title || '').toLowerCase().slice(0, 60)}`;
}

function sameTitle(a, b) {
  return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
}

function unique(list) {
  return [...new Set(list.filter(Boolean))];
}

// Reviewer routing matches repo-relative paths (apps/web/..., docs/api/...), as git prints
// them. Agents sometimes return absolute paths: in the stock-detail run that made round 2
// skip code-reviewer and ui-reviewer. `root` is the checkout's absolute path
// as workflow-git.mjs reports it (a workflow has no filesystem access); it is set from the
// first tree check, before any path is used.
let root = '';
function repoPath(file) {
  let f = String(file || '').trim();
  if (root && f.startsWith(`${root}/`)) f = f.slice(root.length + 1);
  while (f.startsWith('./')) f = f.slice(2);
  return f;
}

// The repository's top-level folders. A finding's path that starts with none of them was
// usually printed by a tool relative to its own package: `pnpm -r typecheck` prints
// "apps/server typecheck: src/app.ts(1,47): ...", and Vitest prints
// "FAIL |@app/server| src/x.test.ts > ...".
const TOP = /^(apps|packages|e2e|docs|openspec|scripts|\.claude|\.agents)\//;

// A finding's file, repo-relative. A package-relative path is joined to the one app that the
// failure's output names for it: on the output lines that mention the path first, then
// anywhere in the output. An app is named by its folder (`apps/server`, the pnpm -r prefix)
// or its package (`@app/server`, the pnpm filter and Vitest project name). With two apps
// named, or none, the path stays as it is: the workflow never guesses between apps.
function findingPath(file, output) {
  const f = repoPath(file);
  if (!f || f.startsWith('/') || TOP.test(f)) return f;
  const text = String(output || '');
  const named = (s) => unique([...s.matchAll(/(?:\bapps\/|@app\/)([\w-]+)/g)].map((m) => m[1]));
  let apps = named(
    text
      .split('\n')
      .filter((l) => l.includes(f))
      .join('\n'),
  );
  if (!apps.length) apps = named(text);
  return apps.length === 1 ? `apps/${apps[0]}/${f}` : f;
}

// Every finding gets its file and owner here: the file is made repo-relative first, then an
// owner given by the reviewer or the build is kept, else `pick` (ownerOf, or folderOwner for a
// failing check) decides from the file. When no builder owns the file, the finding goes to
// FALLBACK_OWNER, logged, and the fix prompt tells that agent to hand it back if the file is
// not in its folder.
function owned(finding, pick, output) {
  const file = finding.file ? findingPath(finding.file, output) : finding.file;
  const owner = OWNERS.includes(finding.owner) ? finding.owner : pick(file);
  if (owner) return { ...finding, file, owner };
  log(
    `No builder owns ${file ? `"${file}"` : 'a finding with no file'} (${finding.title}): it goes to ${FALLBACK_OWNER}, told to hand it back if the file is not in its folder.`,
  );
  return { ...finding, file, owner: FALLBACK_OWNER, ownerUnsure: true };
}

// Blocking findings handed over by build-feature (failing tests from its Tests step). They join
// round 1 like any reviewer's finding. Built after the first tree check, which gives `root`.
const given = Array.isArray(args?.findings) ? args.findings : [];
let seeded = [];
function seed() {
  seeded = given
    .filter((f) => f?.title && f.file && f.scenario)
    .map((f) =>
      owned(
        {
          kind: 'blocking',
          title: String(f.title),
          file: f.file,
          line: f.line,
          scenario: String(f.scenario),
          owner: f.owner,
          by: f.by || 'test-reviewer',
        },
        ownerOf,
        f.scenario,
      ),
    );
  if (seeded.length < given.length) {
    log(`${given.length - seeded.length} finding(s) from the build had no file or scenario and were dropped.`);
  }
}

// Routing: who evaluates this round. Round 1 runs every reviewer that applies. Later rounds
// run only reviewers whose area the fixes touched, plus reviewers that reported blocking
// findings last round (they confirm the fixes). Every reviewer is read-only.
function reviewersFor(files, round, blockingBy) {
  const has = (re) => files.some((f) => re.test(f));
  const wanted = (name, applies) => (round === 1 ? applies : applies || blockingBy.has(name));
  const list = [];
  if (wanted('code-reviewer', has(/^(apps|packages)\//))) {
    // Fresh eyes on a different model than the builders in round 1; cheaper re-checks after.
    list.push({ agent: 'code-reviewer', model: round === 1 ? 'opus' : 'sonnet', effort: 'high' });
  }
  if (wanted('contract-agent', round === 1 || has(/^(docs\/api|openspec)\/|\/protocol\//))) {
    list.push({ agent: 'contract-agent', model: 'opus', job: 'spec-check' });
  }
  if (wanted('test-reviewer', has(/^(apps|packages|e2e)\//))) {
    list.push({ agent: 'test-reviewer', model: 'sonnet', browser: true, job: 'scenario-coverage' });
  }
  if (!noUi && wanted('ui-reviewer', has(/^apps\/web\//))) {
    list.push({ agent: 'ui-reviewer', model: 'sonnet', browser: true });
  }
  return list;
}

function reviewPrompt(r, files, previous, round) {
  const lines = [
    `OpenSpec change: openspec/changes/${change}/ (proposal, design, tasks, specs).`,
    files.length
      ? `Files changed in this round: ${files.join(', ')}.`
      : 'Files changed: run `git diff --name-only main...HEAD`.',
  ];
  if (r.job === 'spec-check') {
    lines.push(
      'Job: check that every spec scenario of the change is met by the code, and that both apps\' own types and example tests match the contract in docs/api (no drift, compatibility kept).',
    );
  }
  if (r.job === 'scenario-coverage') {
    lines.push(
      `Job: map every \`#### Scenario\` in openspec/changes/${change}/specs/ to the tests that check each of its THEN and AND lines. Read the test bodies: a test whose name matches the scenario is not proof, and grep over test names is not a check. Then run the change's unit tests and Playwright specs.`,
      'Report as blocking: every scenario still uncovered or covered only in part (the scenario, the line no test checks, and the test file it belongs in; owner test-engineer), and every failing test (its output; owner the agent whose code is wrong, or test-engineer when the test itself is wrong). Do not write the missing tests: test-engineer writes them in the fix step.',
    );
  }
  if (round === 1 && seeded.length) {
    lines.push('Already blocking from the build\'s Tests step (do not report these again):');
    for (const s of seeded) lines.push(`- ${s.title} (${s.file})`);
  }
  if (previous.length) {
    lines.push(
      'Previous blocking findings. First say for each whether it is fixed (fixed: false when it is not, or when you cannot tell). List each of yours that is not fixed again under findings as blocking. Then review only the changed files:',
    );
    for (const p of previous) lines.push(`- ${p.title} (${p.file || 'no file'}${p.line ? `:${p.line}` : ''})`);
  }
  lines.push(
    'You review only: change no file, not with an edit tool and not through Bash (no sed -i, no redirect into the repository, no snapshot or baseline updates). Reports and screenshots go to test-results/ only. The workflow checks git status after the review and reports any change as a finding.',
    'Classify each finding as blocking, needs-decision or nit, as your instructions define. A blocking finding must name a file and a concrete failure scenario.',
  );
  return lines.join('\n');
}

function fixPrompt(owner, items) {
  return [
    `Fix these blocking findings for OpenSpec change ${change}. Stay in your own folder.`,
    ...items.map(
      (f, i) =>
        `${i + 1}. ${f.title} — ${f.file || 'no file'}${f.line ? `:${f.line}` : ''}\n   Scenario: ${f.scenario}${
          f.ownerUnsure
            ? '\n   The workflow could not tell whose file this is. If it is not in your folder, change nothing for it: list it under notFixed with its repo-relative path and the folder it belongs to.'
            : ''
        }`,
    ),
    'A failing test is the spec: fix the code. Change a test only when it contradicts the spec or the contract, and say so.',
    'If a finding is wrong, do not change code for it: list it under notFixed with one line on why.',
    'Finish with `pnpm check` passing. Return the files you changed as repo-relative paths, such as `apps/web/src/App.tsx`, never absolute ones: the next round picks its reviewers from them.',
  ].join('\n');
}

// The failing check's file decides who fixes it, so it must say which app it is in.
const CHECKS_PROMPT = [
  'Run `pnpm check` from the repository root and report every failure.',
  'Give each file as a repo-relative path, such as `apps/server/src/app.ts`. Some tools print paths relative to their own package, and the line then names the package: `apps/server typecheck: src/app.ts(1,47)` from pnpm, `FAIL |@app/server| src/x.test.ts` from Vitest. Join the two (`apps/server/src/x.test.ts`), and keep the line that names the package in output.',
].join('\n');

// All git goes through a committed script: it refuses to commit on main and writes the
// co-author line itself, so the small agent that runs it has nothing to type or reword.
function git(command, label, phaseName) {
  return agent(
    [
      'From the repository root, run exactly this one command and nothing else:',
      `node .claude/scripts/workflow-git.mjs ${command}`,
      'It prints one JSON object. Return that object as it is, even when ok is false. Do not run git yourself, do not retry, and never push.',
    ].join('\n'),
    { label, phase: phaseName, model: 'haiku', effort: 'low', schema: TREE },
  );
}
const treeState = (label, phaseName) => git('status', label, phaseName);
const commit = (message, phaseName) =>
  git(`commit ${JSON.stringify(message)}`, `commit: ${message}`, phaseName);

// Why a git step failed: the script's own error, files it left uncommitted, or no answer.
function gitProblem(result) {
  if (!result) return 'the git agent returned nothing';
  if (!result.ok) return result.error || 'the script reported a failure';
  return `still uncommitted: ${result.changed.map((c) => c.path).join(', ')}`;
}

// ---------------------------------------------------------------------------
// The loop
// ---------------------------------------------------------------------------
// The files the next round reviews. Every path enters here, repo-relative: the build's list,
// the fix agents' lists and the files changed during review.
let touched = [];
function setTouched(files) {
  touched = unique(files.map(repoPath));
  const outside = touched.filter((f) => f.startsWith('/'));
  if (outside.length) log(`Not inside this checkout, so no reviewer is routed by them: ${outside.join(', ')}`);
}
let previous = [];
let blockingBy = new Set();
const resolvedEarlier = new Set();
const nits = new Map();
const decisions = new Map();
const history = [];
const strayLog = [];

function report(status, round, blocking, extra = {}) {
  return {
    status,
    rounds: round,
    blocking,
    decisions: [...decisions.values()],
    nits: [...nits.values()],
    // Files reviewers changed, per round; see the stray-edit check below.
    stray: strayLog,
    history,
    ...extra,
  };
}

// The loop never ends with uncommitted changes. When it stops on findings it did not fix, files
// changed during the last review are committed on their own, unchecked, and named in the report.
async function stop(status, round, blocking, stray, extra = {}) {
  if (!stray.length) return report(status, round, blocking, extra);
  const saved = await commit(
    `wip(${change}): files changed during evaluation round ${round}, unchecked`,
    `Round ${round}`,
  );
  if (!saved?.ok || saved.changed.length) {
    return report('git-failed', round, blocking, {
      ...extra,
      stoppedAs: status,
      step: 'commit the files changed during review',
      error: gitProblem(saved),
    });
  }
  return report(status, round, blocking, { ...extra, strayCommit: saved.commit });
}

// Each round's stray-edit check compares against a clean tree, so the loop starts from one.
const start = await treeState('tree before round 1', 'Round 1');
if (!start?.ok) {
  return report('git-failed', 0, [], { step: 'status before round 1', error: gitProblem(start) });
}
if (start.changed.length) {
  log('Uncommitted changes before round 1: commit them, then run the loop again.');
  return report('dirty-start', 0, [], { uncommitted: start.changed.map((c) => c.path) });
}
root = String(start.root || '').replace(/\/+$/, '');
setTouched(args?.changed || []);
seed();

for (let round = 1; round <= MAX_ROUNDS; round++) {
  const phaseName = `Round ${round}`;
  phase(phaseName);

  // 1. Scripted checks: cheap and objective, every round.
  const checks = await agent(CHECKS_PROMPT, {
    label: `checks r${round}`,
    phase: phaseName,
    agentType: 'checks-runner',
    model: 'haiku',
    effort: 'low',
    schema: CHECKS,
  });

  // 2. Routed reviewers. Specs that start the app (Playwright) share ports, so those run one
  //    after another; the rest run in parallel with them.
  const reviewers = reviewersFor(touched, round, blockingBy);
  const run = (r) =>
    // Stray edits are re-checked by the tree check, not by reviewers.
    agent(reviewPrompt(r, touched, previous.filter((p) => !p.stray), round), {
      label: `${r.agent} r${round}`,
      phase: phaseName,
      agentType: r.agent,
      model: r.model,
      effort: r.effort,
      schema: FINDINGS,
    }).then((x) => (x ? { r, x } : null));
  const results = await parallel([
    ...reviewers.filter((r) => !r.browser).map((r) => () => run(r)),
    async () => {
      const out = [];
      for (const r of reviewers.filter((x) => x.browser)) out.push(await run(r));
      return out;
    },
  ]);
  const answered = results.flat().filter(Boolean);
  const silent = reviewers.length - answered.length;
  if (silent > 0) log(`Round ${round}: ${silent} reviewer(s) returned nothing; their areas are unverified this round.`);

  // 3. Stray edits. The tree was clean when the round began (the loop starts clean and every
  //    round ends in a commit), and checks and reviewers change nothing. Any file that differs
  //    now is a blocking finding for its owner, who keeps or undoes the change; it is then
  //    committed with the fixes and checked again next round.
  const after = await treeState(`tree after review r${round}`, phaseName);
  if (!after?.ok) {
    return report('git-failed', round, previous, { step: 'status after review', error: gitProblem(after) });
  }
  const names = reviewers.map((r) => r.agent).join(', ') || 'none';
  const stray = after.changed.map((c) => ({
    kind: 'blocking',
    title: `Changed during review: ${c.path}`,
    file: c.path,
    scenario: `Reviewers change nothing, but ${c.path} changed during evaluation round ${round} (checks-runner, then ${names}). Read the change (\`git diff -- ${c.path}\`, or the whole file if it is new). Keep it if it is correct and belongs in your folder; otherwise undo it (\`git checkout -- ${c.path}\`, or delete the file if it is new). Say which under fixed or notFixed.`,
    // git prints repo-relative paths. A file no builder owns goes to FALLBACK_OWNER, whose
    // scenario above already says to undo a change outside its folder.
    owner: ownerOf(c.path) || FALLBACK_OWNER,
    by: 'tree-check',
    stray: true,
  }));
  if (stray.length) {
    strayLog.push({ round, files: stray.map((s) => s.file) });
    log(`Round ${round}: ${stray.length} file(s) changed during review: ${stray.map((s) => s.file).join(', ')}`);
  }

  // 4. Sort findings. Blocking needs a file and a scenario, otherwise it becomes a nit.
  const blocking = round === 1 ? [...seeded] : [];
  for (const { r, x } of answered) {
    for (const f of x.findings || []) {
      const item = { ...f, file: f.file ? findingPath(f.file) : f.file, by: r.agent };
      if (f.kind === 'blocking' && f.file && f.scenario) blocking.push(owned(item, ownerOf));
      else if (f.kind === 'needs-decision') decisions.set(keyOf(item), item);
      else nits.set(keyOf(item), { ...item, kind: 'nit' });
    }
    // A reviewer's own earlier finding that it says is not fixed stays blocking, even if it
    // forgot to list it again.
    for (const p of x.previous || []) {
      if (p.fixed !== false) continue;
      const mine = previous.find((q) => q.by === r.agent && sameTitle(q.title, p.title));
      if (mine && !blocking.some((b) => keyOf(b) === keyOf(mine))) blocking.push(mine);
    }
  }
  for (const c of checks?.failures || []) {
    // Placed against the output first, so the title names the repo-relative file too.
    const file = c.file ? findingPath(c.file, c.output) : c.file;
    blocking.push(
      owned(
        {
          kind: 'blocking',
          title: `${c.check} failed${file ? ` in ${file}` : ''}`,
          file,
          line: c.line,
          scenario: c.output,
          by: 'checks-runner',
        },
        folderOwner,
        c.output,
      ),
    );
  }
  if (!checks) log(`Round ${round}: checks-runner returned nothing; scripted checks unverified.`);
  blocking.push(...stray);

  // Stray edits are a process fault, not a code problem: they block a clean finish but do not
  // count when the stuck rule compares this round's findings with the last round's.
  const code = blocking.filter((f) => !f.stray);
  const previousCode = previous.filter((f) => !f.stray);
  blockingBy = new Set(blocking.map((f) => f.by));
  history.push({ round, reviewers: reviewers.map((r) => r.agent), blocking: code.length, stray: stray.length });
  log(`Round ${round}: ${code.length} blocking · ${stray.length} stray · ${decisions.size} need a decision · ${nits.size} nits`);

  // 5. Stop rules.
  if (!blocking.length) return report('clean', round, []);
  const cameBack = blocking.filter((f) => resolvedEarlier.has(keyOf(f)));
  for (const p of previous) if (!blocking.some((b) => keyOf(b) === keyOf(p))) resolvedEarlier.add(keyOf(p));
  const noProgress = code.length > 0 && code.length >= previousCode.length;
  if (round > 1 && (noProgress || cameBack.length)) {
    return stop('stuck', round, blocking, stray, { cameBack });
  }
  if (round === MAX_ROUNDS) return stop('cap-reached', round, blocking, stray);

  // 6. Optimize: each owner fixes its own findings, in parallel (separate folders).
  const groups = {};
  for (const f of blocking) (groups[f.owner] ||= []).push(f);
  const fixes = await parallel(
    Object.entries(groups).map(
      ([owner, items]) => () =>
        agent(fixPrompt(owner, items), {
          label: `fix ${owner} r${round}`,
          phase: phaseName,
          agentType: owner,
          schema: FIXED,
        }),
    ),
  );
  // A kept stray edit is reviewed next round like any fix.
  setTouched([...fixes.filter(Boolean).flatMap((f) => f.files || []), ...stray.map((s) => s.file)]);
  const saved = await commit(`fix(${change}): evaluate round ${round}`, phaseName);
  if (!saved?.ok || saved.changed.length) {
    return report('git-failed', round, blocking, { step: `commit round ${round}`, error: gitProblem(saved) });
  }
  previous = blocking;
}

return report('cap-reached', MAX_ROUNDS, previous);

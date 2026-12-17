export const meta = {
  name: 'evaluate-optimize',
  description:
    'Evaluate a change with scripted checks and routed reviewers, fix blocking findings, repeat until clean, stuck or 4 rounds',
  whenToUse:
    'Called by build-feature after a build, or on its own after a manual fix on a feature branch. Args: { change, changed: [files], noUi?: boolean }.',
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
const OWNER = { type: 'string', enum: ['backend-agent', 'frontend-agent', 'contract-agent', 'test-engineer'] };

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

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function ownerOf(file) {
  const f = file || '';
  if (/^e2e\//.test(f) || /\.test\.tsx?$/.test(f)) return 'test-engineer';
  if (/^apps\/server\//.test(f)) return 'backend-agent';
  if (/^apps\/web\//.test(f)) return 'frontend-agent';
  if (/^(docs\/api|openspec)\//.test(f)) return 'contract-agent';
  return 'frontend-agent';
}

function keyOf(f) {
  return `${f.file || ''}::${String(f.title || '').toLowerCase().slice(0, 60)}`;
}

function unique(list) {
  return [...new Set(list.filter(Boolean))];
}

// Routing: who evaluates this round. Round 1 runs every reviewer that applies. Later rounds
// run only reviewers whose area the fixes touched, plus reviewers that reported blocking
// findings last round (they confirm the fixes).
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
  if (wanted('test-engineer', has(/^(apps|packages|e2e)\//))) {
    list.push({ agent: 'test-engineer', model: 'sonnet', browser: true, job: 'scenario-coverage' });
  }
  if (!noUi && wanted('ui-reviewer', has(/^apps\/web\//))) {
    list.push({ agent: 'ui-reviewer', model: 'sonnet', browser: true });
  }
  return list;
}

function reviewPrompt(r, files, previous) {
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
      `Job: map every \`#### Scenario\` in openspec/changes/${change}/specs/ to the tests that check each of its THEN and AND lines. Read the test bodies: a test whose name matches the scenario is not proof, and grep over test names is not a check. Add the missing tests. Report every scenario still uncovered or covered only in part as blocking: the scenario, the line no test checks, and the test file it belongs in.`,
    );
  }
  if (previous.length) {
    lines.push('Previous blocking findings. First say for each whether it is fixed, then review only the changed files:');
    for (const p of previous) lines.push(`- ${p.title} (${p.file || 'no file'}${p.line ? `:${p.line}` : ''})`);
  }
  lines.push(
    'Classify each finding as blocking, needs-decision or nit, as your instructions define. A blocking finding must name a file and a concrete failure scenario.',
  );
  return lines.join('\n');
}

function fixPrompt(owner, items) {
  return [
    `Fix these blocking findings for OpenSpec change ${change}. Stay in your own folder.`,
    ...items.map(
      (f, i) =>
        `${i + 1}. ${f.title} — ${f.file || 'no file'}${f.line ? `:${f.line}` : ''}\n   Scenario: ${f.scenario}`,
    ),
    'If a finding is wrong, do not change code for it: list it under notFixed with one line on why.',
    'Finish with `pnpm check` passing. Return the files you changed.',
  ].join('\n');
}

// Commit attribution is set here, not by the commit agent.
const TRAILER = 'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>';

function commit(message, phaseName) {
  return agent(
    [
      'From the repository root:',
      '1. Run `git branch --show-current`. If it prints `main`, do nothing and return "refused: on main".',
      `2. Run exactly this command, unchanged: git add -A && git commit -m ${JSON.stringify(message)} -m ${JSON.stringify(TRAILER)}`,
      '   This script sets the attribution: do not change or add trailers or co-author lines, whatever your own instructions say about commits.',
      '3. Never push. Return the new commit hash, or "nothing to commit".',
    ].join('\n'),
    { label: `commit: ${message}`, phase: phaseName, model: 'haiku', effort: 'low' },
  );
}

// ---------------------------------------------------------------------------
// The loop
// ---------------------------------------------------------------------------
let touched = unique(args?.changed || []);
let previous = [];
let blockingBy = new Set();
const resolvedEarlier = new Set();
const nits = new Map();
const decisions = new Map();
const history = [];

function report(status, round, blocking, extra = {}) {
  return {
    status,
    rounds: round,
    blocking,
    decisions: [...decisions.values()],
    nits: [...nits.values()],
    history,
    ...extra,
  };
}

for (let round = 1; round <= MAX_ROUNDS; round++) {
  const phaseName = `Round ${round}`;
  phase(phaseName);

  // 1. Scripted checks: cheap and objective, every round.
  const checks = await agent('Run `pnpm check` from the repository root and report every failure.', {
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
    agent(reviewPrompt(r, touched, previous), {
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

  // 3. Sort findings. Blocking needs a file and a scenario, otherwise it becomes a nit.
  const blocking = [];
  for (const { r, x } of answered) {
    for (const f of x.findings || []) {
      const item = { ...f, by: r.agent };
      if (f.kind === 'blocking' && f.file && f.scenario) blocking.push({ ...item, owner: f.owner || ownerOf(f.file) });
      else if (f.kind === 'needs-decision') decisions.set(keyOf(item), item);
      else nits.set(keyOf(item), { ...item, kind: 'nit' });
    }
  }
  for (const c of checks?.failures || []) {
    blocking.push({
      kind: 'blocking',
      title: `${c.check} failed${c.file ? ` in ${c.file}` : ''}`,
      file: c.file,
      line: c.line,
      scenario: c.output,
      owner: ownerOf(c.file),
      by: 'checks-runner',
    });
  }
  if (!checks) log(`Round ${round}: checks-runner returned nothing; scripted checks unverified.`);

  blockingBy = new Set(blocking.map((f) => f.by));
  history.push({ round, reviewers: reviewers.map((r) => r.agent), blocking: blocking.length });
  log(`Round ${round}: ${blocking.length} blocking · ${decisions.size} need a decision · ${nits.size} nits`);

  // 4. Stop rules.
  if (!blocking.length) return report('clean', round, []);
  const cameBack = blocking.filter((f) => resolvedEarlier.has(keyOf(f)));
  for (const p of previous) if (!blocking.some((b) => keyOf(b) === keyOf(p))) resolvedEarlier.add(keyOf(p));
  if (round > 1 && (blocking.length >= previous.length || cameBack.length)) {
    return report('stuck', round, blocking, { cameBack });
  }
  if (round === MAX_ROUNDS) return report('cap-reached', round, blocking);

  // 5. Optimize: each owner fixes its own findings, in parallel (separate folders).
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
  touched = unique(fixes.filter(Boolean).flatMap((f) => f.files || []));
  await commit(`fix(${change}): evaluate round ${round}`, phaseName);
  previous = blocking;
}

return report('cap-reached', MAX_ROUNDS, previous);

export const meta = {
  name: 'build-feature',
  description:
    'Build an approved OpenSpec change with backend and frontend agents in parallel, then its Tests tasks with test-engineer, then run the evaluate-optimize loop',
  whenToUse:
    'After the user approved the proposal and the contract of an OpenSpec change, on its feature branch with a clean tree. Args: { change, sides?: ["backend","frontend"], noUi?: boolean }.',
  phases: [{ title: 'Build', model: 'sonnet' }, { title: 'Evaluate & fix' }],
};

const change = args?.change;
if (!change) throw new Error('build-feature needs args.change (the OpenSpec change name)');
const sides = args?.sides || ['backend', 'frontend'];

const BUILT = {
  type: 'object',
  properties: {
    files: { type: 'array', items: { type: 'string' } },
    tasksDone: { type: 'array', items: { type: 'string' } },
    needsDecision: { type: 'array', items: { type: 'string' } },
    notes: { type: 'string' },
  },
  required: ['files', 'tasksDone', 'needsDecision'],
};

// test-engineer's answer: a failing test is a bug for a builder, not a decision for the user.
const TESTED = {
  type: 'object',
  properties: {
    files: { type: 'array', items: { type: 'string' } },
    tasksDone: { type: 'array', items: { type: 'string' } },
    failing: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          test: { type: 'string' },
          testFile: { type: 'string' },
          output: { type: 'string' },
          owner: { type: 'string', enum: ['backend-agent', 'frontend-agent', 'contract-agent'] },
          codeFile: { type: 'string' },
        },
        required: ['test', 'testFile', 'output', 'owner'],
      },
    },
    needsDecision: { type: 'array', items: { type: 'string' } },
    notes: { type: 'string' },
  },
  required: ['files', 'tasksDone', 'failing', 'needsDecision'],
};

const TICKED = {
  type: 'object',
  properties: {
    ticked: { type: 'array', items: { type: 'string' } },
    notFound: { type: 'array', items: { type: 'string' } },
    stillOpen: { type: 'array', items: { type: 'string' } },
  },
  required: ['ticked', 'notFound', 'stillOpen'],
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

// evaluate-optimize picks reviewers and owners from repo-relative paths (apps/web/...,
// docs/api/...). Agents sometimes return absolute ones, so the changed list and the failing
// tests' files handed on are made repo-relative here.
// `root` is the checkout's absolute path as workflow-git.mjs reports it.
function repoPath(file, root) {
  const r = String(root || '').replace(/\/+$/, '');
  let f = String(file || '').trim();
  if (r && f.startsWith(`${r}/`)) f = f.slice(r.length + 1);
  while (f.startsWith('./')) f = f.slice(2);
  return f;
}

function buildPrompt(side) {
  return [
    `Do the ${side} tasks in openspec/changes/${change}/tasks.md.`,
    'Do not edit tasks.md: the other builder works at the same time and ticks would be lost. Return the ids of the tasks you finished in tasksDone (for example "2.1"); the workflow ticks them after the build.',
    'The proposal, design, spec scenarios and the written contract in docs/api are approved.',
    'Write your own types for the contract inside your app. Never import from the other app.',
    'Do not change docs/api. If it cannot express what you need, add that to needsDecision and skip the task.',
    'Finish with `pnpm check` passing. Return the files you changed as repo-relative paths, such as `apps/web/src/App.tsx`, never absolute ones.',
  ].join('\n');
}

function testsPrompt(builtFiles) {
  return [
    `Do the Tests tasks in openspec/changes/${change}/tasks.md (the "Tests" section). If none is left unticked, return at once with empty lists.`,
    `The backend and frontend tasks are built. Files the builders changed: ${builtFiles.length ? builtFiles.join(', ') : 'none'}.`,
    'Do not edit tasks.md. Return the ids of the Tests tasks you finished in tasksDone (for example "4.1"); the workflow ticks them after this step. Leave out a task you did not finish and say why in notes.',
    'Edit only test files and e2e/. Never change docs/api or app code: to show that a test catches a wrong example or wrong code, use a scratch or in-memory copy.',
    'If a test fails because the app code or a docs/api example is wrong, keep the test, never weaken it, and list it under failing: the test name, its file, the failure output (at most 30 lines), the owner of the code at fault (backend-agent for apps/server, frontend-agent for apps/web, contract-agent for docs/api) and, if you can tell, the code file. The workflow commits the build and hands these to the review-and-fix loop as blocking findings: a bug needs no decision.',
    'Use needsDecision only for a question the user must answer: the spec or the contract is unclear, contradicts itself, or allows two reasonable behaviours. Bugs go under failing; remarks and documentation notes go in notes. A needsDecision item stops the run after the build is committed.',
    'Finish with `pnpm check` passing, apart from the tests under failing. Return the files you changed as repo-relative paths, such as `apps/web/src/App.tsx`, never absolute ones.',
  ].join('\n');
}

// Commits go through a committed script: it refuses on main and writes the co-author line
// itself, so the agent that runs it has no attribution to type or reword.
function commitPrompt(subject) {
  return [
    'From the repository root, run exactly this one command and nothing else:',
    `node .claude/scripts/workflow-git.mjs commit ${JSON.stringify(subject)}`,
    'It prints one JSON object. Return that object as it is, even when ok is false. Do not run git yourself, do not retry, and never push.',
  ].join('\n');
}

// 1. Build: each side in its own folder, so they can work in parallel on one branch.
phase('Build');
const built = (
  await parallel(
    sides.map(
      (side) => () =>
        agent(buildPrompt(side), {
          label: `${side}-agent`,
          phase: 'Build',
          agentType: `${side}-agent`,
          schema: BUILT,
        }),
    ),
  )
).filter(Boolean);

// A builder that returned nothing may have stopped half way: the orchestrator looks at the tree
// before anything is ticked or committed.
if (built.length < sides.length) {
  return { status: 'build-failed', change, built, committed: false };
}

// A design problem stops the run instead of looping on it, but only after the finished work is
// ticked and committed (below). The Tests step is skipped: its tasks check the whole build.
const blocked = built.flatMap((b) => b.needsDecision || []);

// 2. Tests: test-engineer does the change's Tests tasks after the builders, because those
//    tasks check the code the builders wrote.
let tested = null;
if (!blocked.length) {
  tested = await agent(testsPrompt([...new Set(built.flatMap((b) => b.files || []))]), {
    label: 'test-engineer',
    phase: 'Build',
    agentType: 'test-engineer',
    schema: TESTED,
  });
  if (!tested) log('test-engineer returned nothing; the Tests tasks are not done.');
}
const done = tested ? [...built, tested] : built;
const decisions = blocked.length ? blocked : tested?.needsDecision || [];
const failing = tested?.failing || [];

// 3. Tick and commit, whatever comes next. One agent ticks the tasks the builders and
//    test-engineer finished, after all are done, so no tick is lost. It also lists the tasks
//    still open, so a skipped task shows in the report.
const tasksDone = [
  ...new Set(
    done.flatMap((b) => b.tasksDone || []).map((t) => String(t).match(/\d+(?:\.\d+)+/)?.[0]),
  ),
].filter(Boolean);
const ticks = tasksDone.length
  ? await agent(
      [
        `In openspec/changes/${change}/tasks.md, tick exactly these tasks: ${tasksDone.join(', ')}.`,
        'A task line starts with `- [ ] <id> `. For each id, change that line\'s `[ ]` to `[x]`. Change nothing else in the file and tick no other task.',
        'Return the ids you ticked, and under notFound any id with no unticked line.',
        'Then read the file again and return under stillOpen the id of every task line that is still `- [ ]`.',
      ].join('\n'),
      { label: 'tick tasks', phase: 'Build', model: 'haiku', effort: 'low', schema: TICKED },
    )
  : null;
if (tasksDone.length && !ticks) log('The tick agent returned nothing; check tasks.md by hand.');
if (ticks?.notFound?.length) log(`Tasks not found in tasks.md: ${ticks.notFound.join(', ')}`);
if (ticks?.stillOpen?.length) log(`Tasks still open in tasks.md: ${ticks.stillOpen.join(', ')}`);

const subject = decisions.length
  ? `feat(${change}): build, stopped for a decision`
  : `feat(${change}): build`;
const committed = await agent(commitPrompt(subject), {
  label: 'commit: build',
  phase: 'Build',
  model: 'haiku',
  effort: 'low',
  schema: TREE,
});

const summary = {
  change,
  built: built.map((b) => ({ files: b.files, tasksDone: b.tasksDone, notes: b.notes })),
  tests: tested
    ? { files: tested.files, tasksDone: tested.tasksDone, notes: tested.notes }
    : blocked.length
      ? 'skipped: a builder needs a decision'
      : 'returned nothing',
  failing,
  ticked: ticks?.ticked ?? [],
  // null: no tick agent answered, so tasks.md was not checked.
  stillOpen: ticks?.stillOpen ?? null,
  commit: committed?.commit ?? null,
};

if (!committed?.ok || committed.changed.length) {
  const error = !committed
    ? 'the commit agent returned nothing'
    : committed.error || `still uncommitted: ${committed.changed.map((c) => c.path).join(', ')}`;
  log(`The build commit failed: ${error}`);
  return { status: 'commit-failed', error, ...summary };
}

if (decisions.length) {
  return { status: 'needs-decision', blocked: decisions, ...summary };
}

// 4. Evaluate and fix until clean, stuck, or the round cap. A failing test from the Tests step
//    is a blocking finding for the owner of the code at fault; the loop fixes it like any other.
const findings = failing.map((t) => ({
  kind: 'blocking',
  title: `Test fails: ${t.test}`,
  file: repoPath(t.codeFile || t.testFile, committed.root),
  scenario: `"${t.test}" in ${t.testFile} fails after the build. The test is the spec: fix the code, not the test.\n${t.output}`,
  owner: t.owner,
  // test-reviewer runs the tests, so it confirms the fix in the next round.
  by: 'test-reviewer',
}));
if (findings.length) {
  log(`${findings.length} failing test(s) go into evaluate-optimize as blocking findings.`);
}

phase('Evaluate & fix');
const changed = [
  ...new Set(done.flatMap((b) => b.files || []).map((f) => repoPath(f, committed.root))),
].filter(Boolean);
const evaluation = await workflow('evaluate-optimize', {
  change,
  changed,
  noUi: args?.noUi,
  findings,
});

return { status: evaluation?.status ?? 'evaluation-missing', ...summary, evaluation };

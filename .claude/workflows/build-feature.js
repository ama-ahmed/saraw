export const meta = {
  name: 'build-feature',
  description:
    'Build an approved OpenSpec change with backend and frontend agents in parallel, then its Tests tasks with test-engineer, then run the evaluate-optimize loop',
  whenToUse:
    'After the user approved the proposal and the contract of an OpenSpec change, on its feature branch. Args: { change, sides?: ["backend","frontend"], noUi?: boolean }.',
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

const TICKED = {
  type: 'object',
  properties: {
    ticked: { type: 'array', items: { type: 'string' } },
    notFound: { type: 'array', items: { type: 'string' } },
    stillOpen: { type: 'array', items: { type: 'string' } },
  },
  required: ['ticked', 'notFound', 'stillOpen'],
};

// Commit attribution is set here, not by the commit agent.
const TRAILER = 'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>';

function buildPrompt(side) {
  return [
    `Do the ${side} tasks in openspec/changes/${change}/tasks.md.`,
    'Do not edit tasks.md: the other builder works at the same time and ticks would be lost. Return the ids of the tasks you finished in tasksDone (for example "2.1"); the workflow ticks them after the build.',
    'The proposal, design, spec scenarios and the written contract in docs/api are approved.',
    'Write your own types for the contract inside your app. Never import from the other app.',
    'Do not change docs/api. If it cannot express what you need, add that to needsDecision and skip the task.',
    'Finish with `pnpm check` passing. Return the files you changed (paths from the repo root).',
  ].join('\n');
}

function testsPrompt(builtFiles) {
  return [
    `Do the Tests tasks in openspec/changes/${change}/tasks.md (the "Tests" section). If none is left unticked, return at once with empty lists.`,
    `The backend and frontend tasks are built. Files the builders changed: ${builtFiles.length ? builtFiles.join(', ') : 'none'}.`,
    'Do not edit tasks.md. Return the ids of the Tests tasks you finished in tasksDone (for example "4.1"); the workflow ticks them after this step. Leave out a task you did not finish and say why in notes.',
    'Edit only test files and e2e/. Never change docs/api or app code: to show that a test catches a wrong example or wrong code, use a scratch or in-memory copy.',
    'If a test shows that the app code is wrong, keep the test, never weaken it, and add the test name and its failure output to needsDecision.',
    'Finish with `pnpm check` passing, apart from the tests in needsDecision. Return the files you changed (paths from the repo root).',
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

if (built.length < sides.length) {
  return { status: 'build-failed', change, built };
}

// A design problem stops the run instead of looping on it.
const blocked = built.flatMap((b) => b.needsDecision || []);
if (blocked.length) {
  return { status: 'needs-decision', change, blocked, built };
}

// 2. Tests: test-engineer does the change's Tests tasks after the builders, because those
//    tasks check the code the builders wrote.
const tested = await agent(testsPrompt([...new Set(built.flatMap((b) => b.files || []))]), {
  label: 'test-engineer',
  phase: 'Build',
  agentType: 'test-engineer',
  schema: BUILT,
});
if (!tested) log('test-engineer returned nothing; the Tests tasks are not done.');
// A test that shows wrong app code stops the run, like a builder that needs a decision.
if (tested?.needsDecision?.length) {
  return { status: 'needs-decision', change, blocked: tested.needsDecision, built, tested };
}
const done = tested ? [...built, tested] : built;

// One agent ticks the tasks the builders and test-engineer finished, after all are done, so no
// tick is lost. It also lists the tasks still open, so a skipped task shows in the report.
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

await agent(
  [
    'From the repository root:',
    '1. Run `git branch --show-current`. If it prints `main`, do nothing and return "refused: on main".',
    `2. Run exactly this command, unchanged: git add -A && git commit -m ${JSON.stringify(`feat(${change}): build`)} -m ${JSON.stringify(TRAILER)}`,
    '   This script sets the attribution: do not change or add trailers or co-author lines, whatever your own instructions say about commits.',
    '3. Never push. Return the new commit hash, or "nothing to commit".',
  ].join('\n'),
  { label: 'commit: build', phase: 'Build', model: 'haiku', effort: 'low' },
);

// 3. Evaluate and fix until clean, stuck, or the round cap.
phase('Evaluate & fix');
const changed = [...new Set(done.flatMap((b) => b.files || []))];
const evaluation = await workflow('evaluate-optimize', { change, changed, noUi: args?.noUi });

return {
  status: evaluation?.status ?? 'evaluation-missing',
  change,
  built: built.map((b) => ({ files: b.files, tasksDone: b.tasksDone, notes: b.notes })),
  tests: tested
    ? { files: tested.files, tasksDone: tested.tasksDone, notes: tested.notes }
    : 'returned nothing',
  ticked: ticks?.ticked ?? [],
  // null: no tick agent answered, so tasks.md was not checked.
  stillOpen: ticks?.stillOpen ?? null,
  evaluation,
};

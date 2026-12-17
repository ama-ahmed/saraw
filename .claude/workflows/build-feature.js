export const meta = {
  name: 'build-feature',
  description:
    'Build an approved OpenSpec change with backend and frontend agents in parallel, then run the evaluate-optimize loop',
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

function buildPrompt(side) {
  return [
    `Do the ${side} tasks in openspec/changes/${change}/tasks.md and tick each one off.`,
    'The proposal, design, spec scenarios and the written contract in docs/api are approved.',
    'Write your own types for the contract inside your app. Never import from the other app.',
    'Do not change docs/api. If it cannot express what you need, add that to needsDecision and skip the task.',
    'Finish with `pnpm check` passing. Return the files you changed (paths from the repo root).',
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

await agent(
  [
    'From the repository root:',
    '1. Run `git branch --show-current`. If it prints `main`, do nothing and return "refused: on main".',
    `2. Run: git add -A && git commit -m ${JSON.stringify(`feat(${change}): build`)} -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`,
    '3. Never push. Return the new commit hash, or "nothing to commit".',
  ].join('\n'),
  { label: 'commit: build', phase: 'Build', model: 'haiku', effort: 'low' },
);

// 2. Evaluate and fix until clean, stuck, or the round cap.
phase('Evaluate & fix');
const changed = [...new Set(built.flatMap((b) => b.files || []))];
const evaluation = await workflow('evaluate-optimize', { change, changed, noUi: args?.noUi });

return {
  status: evaluation?.status ?? 'evaluation-missing',
  change,
  built: built.map((b) => ({ files: b.files, tasksDone: b.tasksDone, notes: b.notes })),
  evaluation,
};

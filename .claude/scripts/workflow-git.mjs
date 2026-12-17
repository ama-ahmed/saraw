// The only git the workflows run. Their small agents call it, so the co-author line and the
// "never on main" rule are code, not instructions an agent can reword.
//
//   node .claude/scripts/workflow-git.mjs status
//   node .claude/scripts/workflow-git.mjs commit "<subject>"
//
// Both print one JSON object: { ok, branch, commit, error, changed, root }. `changed` lists
// every file that differs from HEAD (staged or not, and untracked files git does not ignore),
// each with a hash of its content, so a workflow can tell whether a step changed the tree.
// `root` is the absolute path of the checkout: workflows have no filesystem access, and use it
// to turn absolute paths that agents return into repo-relative ones.
//
// `commit` refuses on main or with no branch, and refuses a subject that is empty, has more
// than one line, or carries its own co-author line. It stages everything, writes the message
// itself (subject, blank line, the project's co-author line) and checks the commit it made.
// `commit` is empty when there was nothing to commit. Exit code 1 when `ok` is false.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// The project's commit attribution. Change it here only.
const TRAILER = 'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>';

// The checkout this copy of the script belongs to (the main checkout or a worktree).
const root = resolve(import.meta.dirname, '..', '..');

function git(args, input) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', input });
  return { status: result.status, out: result.stdout ?? '', err: (result.stderr ?? '').trim() };
}

function branchName() {
  return git(['branch', '--show-current']).out.trim();
}

// Every path that differs from HEAD, with a hash of what is on disk ("deleted" if nothing is).
function changedFiles() {
  const status = git(['status', '--porcelain=v1', '-z', '--untracked-files=all']);
  if (status.status !== 0) throw new Error(`git status failed: ${status.err}`);
  const entries = status.out.split('\0').filter(Boolean);
  const paths = [];
  for (let i = 0; i < entries.length; i++) {
    const code = entries[i].slice(0, 2);
    paths.push(entries[i].slice(3));
    // A rename or copy is followed by its old path, which is not a separate entry.
    if (code.includes('R') || code.includes('C')) i++;
  }
  return paths.sort().map((path) => {
    const hash = git(['hash-object', '--', path]);
    return { path, hash: hash.status === 0 ? hash.out.trim() : 'deleted' };
  });
}

function print(result) {
  const out = { ok: true, branch: '', commit: '', error: '', changed: [], root, ...result };
  process.stdout.write(`${JSON.stringify(out)}\n`);
  process.exit(out.ok ? 0 : 1);
}

function fail(error) {
  let changed = [];
  try {
    changed = changedFiles();
  } catch {
    // Report the first problem; an unreadable tree shows up in that message anyway.
  }
  print({ ok: false, branch: branchName(), error, changed });
}

function commit(subject) {
  const branch = branchName();
  if (!branch) fail('refused: no branch is checked out');
  if (branch === 'main') fail('refused: on main');
  if (typeof subject !== 'string' || !subject.trim()) fail('refused: empty subject');
  if (/[\r\n]/.test(subject)) fail('refused: the subject must be one line');
  if (/co-authored-by/i.test(subject)) fail('refused: the script adds the co-author line itself');

  const add = git(['add', '-A']);
  if (add.status !== 0) fail(`git add failed: ${add.err}`);
  // Exit code 0 means nothing is staged.
  if (git(['diff', '--cached', '--quiet']).status === 0) {
    print({ branch, changed: changedFiles() });
  }

  const message = `${subject.trim()}\n\n${TRAILER}\n`;
  const made = git(['commit', '--quiet', '--cleanup=strip', '-F', '-'], message);
  if (made.status !== 0) fail(`git commit failed: ${made.err}`);

  const hash = git(['rev-parse', 'HEAD']).out.trim();
  // A git hook or template could still change the message: check what was written.
  const written = git(['log', '-1', '--format=%B']).out.trim();
  if (written !== message.trim()) {
    fail(`commit ${hash} was made, but its message is not the one given:\n${written}`);
  }
  print({ branch, commit: hash, changed: changedFiles() });
}

const [command, ...rest] = process.argv.slice(2);
try {
  if (command === 'status' && rest.length === 0) {
    print({
      branch: branchName(),
      commit: git(['rev-parse', 'HEAD']).out.trim(),
      changed: changedFiles(),
    });
  } else if (command === 'commit' && rest.length === 1) {
    commit(rest[0]);
  } else {
    fail('usage: workflow-git.mjs status | workflow-git.mjs commit "<subject>"');
  }
} catch (error) {
  fail(String(error?.message ?? error));
}

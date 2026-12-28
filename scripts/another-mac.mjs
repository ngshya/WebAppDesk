/**
 * Waits for the checks of a pull request, and runs again those of macOS when GitHub had no free Mac.
 *
 *   node scripts/another-mac.mjs <repository> <branch> <commit>
 *
 * Used by another-mac.yml. It needs `gh` and the permission to write actions.
 */
import { execFileSync } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { lacksMac } from './release-rules.mjs';

/** The first one, and three more. */
const ATTEMPTS = 4;
const STEP_MS = 60_000;

const [repository, branch, head] = process.argv.slice(2);
if (!repository || !branch || !head) {
  console.error('Use: node scripts/another-mac.mjs <repository> <branch> <commit>');
  process.exit(1);
}
const ask = (path, ...more) => {
  const answer = execFileSync('gh', ['api', `repos/${repository}/${path}`, ...more], { encoding: 'utf8' });
  return answer.trim() ? JSON.parse(answer) : null;
};

/** Attempts already asked for: for a moment GitHub still shows the one before as the last. */
let asked = 0;
// The limit of the time is in the workflow.
for (;; await pause(STEP_MS)) {
  let run;
  try {
    run = ask(`actions/workflows/ci.yml/runs?event=pull_request&head_sha=${head}&per_page=1`).workflow_runs[0];
    if (run?.status !== 'completed' || run.run_attempt <= asked) continue;
    if (run.conclusion !== 'failure' || !lacksMac(ask(`actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`).jobs)) {
      console.log(`The checks have ended (${run.conclusion}): nothing to repeat.`);
      break;
    }
    if (run.run_attempt >= ATTEMPTS) {
      console.log(`No free Mac in ${ATTEMPTS} attempts. Try again later, by hand.`);
      break;
    }
    // Run again, old checks would stop those of a newer commit.
    if (ask(`git/ref/heads/${branch}`).object.sha !== head) {
      console.log('There is a newer commit, with checks of its own.');
      break;
    }
  } catch (error) {
    // GitHub does not always answer: the next minute may be better.
    console.log(`No answer: ${error instanceof Error ? error.message.split('\n')[0] : 'unknown'}`);
    continue;
  }
  ask(`actions/runs/${run.id}/rerun-failed-jobs`, '--method', 'POST');
  asked = run.run_attempt;
  console.log(`No free Mac: attempt ${asked + 1} of ${ATTEMPTS}.`);
}

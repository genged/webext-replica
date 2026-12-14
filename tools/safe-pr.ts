/**
 * Is the checked-out branch safe to merge without a person? Prints why not, and exits 1.
 *
 *   npx tsx tools/safe-pr.ts [base]      # base defaults to origin/main
 *
 * Only the mechanical half: the PR reviewer schedule also needs every CI check green and its
 * own reading of the diff before it merges. The rules are in tools/safe-pr-lib.ts.
 */
import { execFileSync } from 'node:child_process';
import { check, type FileChange } from './safe-pr-lib.js';

const base = process.argv[2] ?? 'origin/main';
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
const range = `${base}...HEAD`;

const counts = new Map<string, [number, number]>();
for (const line of git('diff', '--numstat', '--no-renames', range).split('\n').filter(Boolean)) {
  const [a, r, path] = line.split('\t');
  counts.set(path, [Number(a) || 0, Number(r) || 0]);
}
const files: FileChange[] = git('diff', '--name-status', '--no-renames', range)
  .split('\n')
  .filter(Boolean)
  .map((line) => {
    const [status, path] = line.split('\t');
    const [added, removed] = counts.get(path) ?? [0, 0];
    return { path, status, added, removed };
  });

const addedLines = git('diff', '-U0', '--no-renames', range, '--', 'cases', 'src/fake')
  .split('\n')
  .filter((l) => l.startsWith('+') && !l.startsWith('+++'))
  .map((l) => l.slice(1));

const untested = (ref: string) => {
  try {
    return JSON.parse(git('show', `${ref}:untested-options.json`));
  } catch {
    return {};
  }
};
const mergeBase = git('merge-base', base, 'HEAD').trim();

const problems = check({ files, addedLines, untestedBefore: untested(mergeBase), untestedAfter: untested('HEAD') });
if (problems.length) {
  console.log(`Not safe to merge unattended (${problems.length}):`);
  for (const p of problems) console.log(`  ✗ ${p}`);
  process.exit(1);
}
console.log(`Safe to merge unattended: ${files.length} files, only new cases and recordings, replica code within limits.`);

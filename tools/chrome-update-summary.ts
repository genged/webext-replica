/**
 * Markdown summary for a chrome-update pull request: which recordings changed between two Chrome
 * versions, and which behaviors those traces are evidence for.
 *   npx tsx tools/chrome-update-summary.ts <old-version> <new-version>
 */
import { execFileSync } from 'node:child_process';
import { evidence } from './behaviors.js';

const [from, to] = process.argv.slice(2);
// GitHub rejects pull request bodies over 65,536 characters.
const LIMIT = 60_000;
const lines: string[] = [];
const log = console.log;
console.log = (...a: unknown[]) => void lines.push(a.join(' '));
process.on('exit', () => {
  let body = lines.join('\n');
  if (body.length > LIMIT) body = body.slice(0, LIMIT) + '\n\n… (truncated: see the recordings diff in this PR)';
  log(body);
});
const git = (...a: string[]) => execFileSync('git', a, { encoding: 'utf8' });
const changed = git('status', '--porcelain', '--untracked-files=all', '--', 'recordings', ':!recordings/chrome-version.json')
  .split('\n')
  .filter(Boolean)
  .map((l) => l.slice(3).replace(/^recordings\//, '').replace(/\.json$/, ''));

// Version-only changes (the "chrome" field) are not behavior changes.
const behavioral = changed.filter((c) => {
  const diff = git('diff', '-U0', '--', `recordings/${c}.json`);
  return diff.split('\n').some((l) => /^[+-](?![+-])/.test(l) && !/"chrome":/.test(l));
});

const ev = evidence();
const affected = new Set<string>();
for (const [behavior, cases] of ev) for (const c of behavioral) if (cases.has(c)) affected.add(behavior);

console.log(`# Chrome ${to} changed ${affected.size} behavior${affected.size === 1 ? '' : 's'}`);
console.log();
console.log(`The recorder re-recorded every case against Chrome for Testing ${to} (was ${from}).`);
console.log();
if (!behavioral.length) {
  console.log('No recording changed apart from the Chrome version. Merging this updates the version.');
} else {
  console.log(`## Changed traces (${behavioral.length})`);
  console.log();
  for (const c of behavioral) {
    console.log(`<details><summary><code>${c}</code></summary>`);
    console.log();
    console.log('```diff');
    console.log(git('diff', '-U2', '--', `recordings/${c}.json`).split('\n').slice(4, 80).join('\n'));
    console.log('```');
    console.log('</details>');
    console.log();
  }
  console.log('## Behaviors with changed evidence');
  console.log();
  for (const b of [...affected].sort()) console.log(`- \`${b}\``);
}
console.log();
console.log('## Hand this to an agent');
console.log();
console.log('A maintainer starts the work: comment `@codex` on this PR (Codex cloud), or check out the branch and run `codex` locally, with:');
console.log();
console.log('> Chrome changed the behaviors listed above. Follow AGENTS.md: change `src/fake/**` and SPEC.md until `npm run check` and `npx vitest run` pass. Never edit `recordings/`.');

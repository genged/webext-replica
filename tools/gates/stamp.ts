/**
 * Golden stamp gate. Golden traces may change only through the mandrel:
 *  - goldens/STAMP's hash matches the trace files, and every golden names the stamped Chrome
 *  - every case has a golden and every golden has a case
 *  - with BASE_REF set (CI on a pull request), every commit since BASE_REF that touches
 *    goldens/ carries a `Mandrel-Run:` trailer, and, when MANDREL_AUTHORS is set, is
 *    authored by one of those identities (the canary's bot account)
 * The `verify-goldens` CI job re-records changed cases in real Chrome as the final check.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { cases } from '../../cases/index.js';
import { hashGoldens, readStamp, traceFiles } from '../stamp-lib.js';

const root = new URL('../..', import.meta.url).pathname;
const goldens = `${root}goldens`;
const problems: string[] = [];
const stamp = readStamp(goldens);

if (hashGoldens(goldens) !== stamp.sha256) problems.push('goldens/traces do not match goldens/STAMP: traces were edited outside the mandrel');
const files = traceFiles(goldens);
if (files.length !== stamp.cases) problems.push(`STAMP lists ${stamp.cases} traces, found ${files.length}`);
const names = new Set<string>();
for (const f of files) {
  const g = JSON.parse(readFileSync(f, 'utf8'));
  names.add(g.case);
  if (g.chrome !== stamp.chrome) problems.push(`${g.case}: recorded with Chrome ${g.chrome}, STAMP says ${stamp.chrome}`);
  if (f !== `${goldens}/traces/${g.case}.json`) problems.push(`${f}: file name does not match case ${g.case}`);
}
for (const c of cases) if (!names.has(c.name)) problems.push(`${c.name}: case has no golden (run the mandrel)`);
for (const n of names) if (!cases.some((c) => c.name === n)) problems.push(`${n}: golden has no case`);

const base = process.env.BASE_REF;
if (base) {
  const git = (...a: string[]) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
  const authors = (process.env.MANDREL_AUTHORS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const sha of git('rev-list', `${base}..HEAD`, '--', 'goldens').split('\n').filter(Boolean)) {
    const body = git('show', '-s', '--format=%B', sha);
    const author = git('show', '-s', '--format=%an <%ae>', sha);
    if (!/^Mandrel-Run: \S+/m.test(body)) problems.push(`${sha.slice(0, 8)} changes goldens/ without a Mandrel-Run: trailer`);
    if (authors.length && !authors.some((a) => author.includes(a))) problems.push(`${sha.slice(0, 8)} changes goldens/ but is authored by ${author}, not the mandrel`);
  }
}

for (const p of problems) console.log(`  ✗ ${p}`);
console.log(`stamp: Chrome ${stamp.chrome}, ${files.length} traces${problems.length ? `; ${problems.length} problem(s)` : ', intact'}`);
if (problems.length) process.exitCode = 1;

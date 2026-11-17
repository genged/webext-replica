/**
 * Recordings gate. Recordings may change only through the recorder:
 *  - recordings/chrome-version.json's hash matches the trace files, and every recording names that Chrome
 *  - every case has a recording and every recording has a case
 *  - with BASE_REF set (CI on a pull request), every commit since BASE_REF that touches
 *    recordings/ carries a `Recorded-By:` trailer, and, when RECORDER_AUTHORS is set, is
 *    authored by one of those identities (the chrome-update workflow's bot account)
 * The `verify-recordings` CI job re-records changed cases in real Chrome as the final check.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { cases } from '../../cases/index.js';
import { hashRecordings, readVersion, recordingFiles } from '../recordings-lib.js';

const root = new URL('../..', import.meta.url).pathname;
const recordings = `${root}recordings`;
const problems: string[] = [];
const version = readVersion(recordings);

if (hashRecordings(recordings) !== version.sha256) problems.push('recordings do not match the hash in recordings/chrome-version.json: they were edited outside the recorder');
const files = recordingFiles(recordings);
if (files.length !== version.cases) problems.push(`chrome-version.json lists ${version.cases} recordings, found ${files.length}`);
const names = new Set<string>();
for (const f of files) {
  const g = JSON.parse(readFileSync(f, 'utf8'));
  names.add(g.case);
  if (g.chrome !== version.chrome) problems.push(`${g.case}: recorded with Chrome ${g.chrome}, chrome-version.json says ${version.chrome}`);
  if (f !== `${recordings}/${g.case}.json`) problems.push(`${f}: file name does not match case ${g.case}`);
}
for (const c of cases) if (!names.has(c.name)) problems.push(`${c.name}: case has no recording (run the recorder)`);
for (const n of names) if (!cases.some((c) => c.name === n)) problems.push(`${n}: recording has no case`);

const base = process.env.BASE_REF;
if (base) {
  const git = (...a: string[]) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
  const authors = (process.env.RECORDER_AUTHORS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const sha of git('rev-list', `${base}..HEAD`, '--', 'recordings').split('\n').filter(Boolean)) {
    const body = git('show', '-s', '--format=%B', sha);
    const author = git('show', '-s', '--format=%an <%ae>', sha);
    if (!/^Recorded-By: \S+/m.test(body)) problems.push(`${sha.slice(0, 8)} changes recordings/ without a Recorded-By: trailer`);
    if (authors.length && !authors.some((a) => author.includes(a))) problems.push(`${sha.slice(0, 8)} changes recordings/ but is authored by ${author}, not the recorder`);
  }
}

for (const p of problems) console.log(`  ✗ ${p}`);
console.log(`recordings: Chrome ${version.chrome}, ${files.length} recordings${problems.length ? `; ${problems.length} problem(s)` : ', intact'}`);
if (problems.length) process.exitCode = 1;

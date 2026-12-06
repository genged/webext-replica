/**
 * Coverage gate. Fails on silent gaps between Chrome's API surface, SPEC.md and the evidence:
 *  - every function and event of the in-scope namespaces has a SPEC.md row
 *  - a `verified` row cites ≥ MIN_CASES cases whose recordings exercise that behavior
 *  - an unimplemented behavior is `unsupported`, an implemented one is not
 *  - every option and enum value of a verified function is used by a recorded call that
 *    succeeds, or is listed in untested-options.json, which lists nothing else (tools/options.ts)
 *  - options the replica is known to ignore (src/fake/ignored-options.ts) are untested ones
 *  - generated files (cases/index.ts, src/generated/*) are up to date
 *  - SPEC.md and README.md name the recorded Chrome version (tools/chrome-stamp.ts)
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { evidence, inventory } from '../behaviors.js';
import { parseSpec, renderStatus } from '../gen-status.js';
import { readVersion } from '../recordings-lib.js';
import { compareUntested, misdeclared, optionCoverage, readUntested, unlistedIgnored } from '../options.js';
import { UNTESTED_MODULE, renderUntested } from '../gen-untested.js';
import { STAMPED_DOCS, stampChromeVersion } from '../chrome-stamp.js';

const MIN_CASES = Number(process.env.MIN_CASES ?? 1);
const root = new URL('../..', import.meta.url).pathname;
const problems: string[] = [];

const rows = new Map(parseSpec().map((r) => [r.behavior, r]));
const ev = evidence();
const inv = inventory();

for (const b of inv) {
  const row = rows.get(b.name);
  if (!row) {
    problems.push(`${b.name}: no SPEC.md row (run: npx tsx tools/spec-sync.ts)`);
    continue;
  }
  if (!b.implemented && row.status !== 'unsupported') problems.push(`${b.name}: not implemented but SPEC.md says ${row.status}`);
  if (b.implemented && row.status === 'unsupported') problems.push(`${b.name}: implemented but SPEC.md says unsupported`);
  if (row.status === 'verified') {
    const proven = ev.get(b.name) ?? new Set();
    const cited = row.cases.filter((c) => proven.has(c));
    for (const c of row.cases) if (!proven.has(c)) problems.push(`${b.name}: cites ${c}, whose recording does not exercise it`);
    if (cited.length < MIN_CASES) problems.push(`${b.name}: verified with ${cited.length} case(s), needs ${MIN_CASES}`);
  }
}
for (const name of rows.keys()) if (!inv.some((b) => b.name === name)) problems.push(`${name}: SPEC.md row for a behavior the fake doesn't expose`);

const options = optionCoverage();
problems.push(...misdeclared(options), ...compareUntested(options, readUntested()), ...unlistedIgnored(readUntested()));

const check = (file: string, expected: string, fix: string) => {
  if (readFileSync(`${root}${file}`, 'utf8') !== expected) problems.push(`${file} is stale (run: ${fix})`);
};
check(UNTESTED_MODULE, renderUntested(readFileSync(`${root}untested-options.json`, 'utf8')), 'npx tsx tools/gen-untested.ts');
check('src/generated/status.ts', renderStatus(parseSpec(), readVersion(`${root}recordings`).chrome), 'npx tsx tools/gen-status.ts');
for (const file of STAMPED_DOCS) {
  const text = readFileSync(`${root}${file}`, 'utf8');
  check(file, stampChromeVersion(text, readVersion(`${root}recordings`).chrome), 'npx tsx tools/spec-sync.ts');
}
const before = readFileSync(`${root}cases/index.ts`, 'utf8');
execFileSync('npx', ['tsx', `${root}tools/gen-cases.ts`], { stdio: 'ignore' });
if (readFileSync(`${root}cases/index.ts`, 'utf8') !== before) problems.push('cases/index.ts was stale (regenerated; commit it)');
const schemasBefore = readFileSync(`${root}src/generated/schemas.ts`, 'utf8');
execFileSync('npx', ['tsx', `${root}tools/gen-schemas.ts`], { stdio: 'ignore' });
if (readFileSync(`${root}src/generated/schemas.ts`, 'utf8') !== schemasBefore) problems.push('src/generated/schemas.ts was stale (regenerated; commit it)');

const declaredCount = [...options.values()].reduce((n, o) => n + o.declared.size, 0);
const untestedCount = [...options.values()].reduce((n, o) => n + o.untested.length, 0);
const tally = (s: string) => [...rows.values()].filter((r) => r.status === s).length;
for (const p of problems) console.log(`  ✗ ${p}`);
console.log(`coverage: ${rows.size} behaviors — ${tally('verified')} verified, ${tally('unverified')} unverified, ${tally('unsupported')} unsupported${problems.length ? `; ${problems.length} problem(s)` : ''}`);
console.log(`options: ${declaredCount - untestedCount} of ${declaredCount} tested, ${untestedCount} untested (npm run options)`);
if (problems.length) process.exitCode = 1;

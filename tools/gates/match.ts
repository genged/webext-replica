/**
 * Match gate: every case run against the fake must equal its recording, byte for byte.
 *   npx tsx tools/gates/match.ts [prefix...]      DIFF=1 to print full diffs
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { cases } from '../../cases/index.js';
import { runInFake } from '../../harness/run-fake.js';
import { readVersion } from '../recordings-lib.js';
import { diffLines } from '../diff.js';

const root = new URL('../..', import.meta.url).pathname;
const version = readVersion(`${root}recordings`);
const filters = process.argv.slice(2);
let failed = 0;
let missing = 0;
for (const def of cases) {
  if (filters.length && !filters.some((f) => def.name.startsWith(f))) continue;
  const file = `${root}recordings/${def.name}.json`;
  if (!existsSync(file)) {
    missing++;
    console.log(`  MISSING  ${def.name} (no recording: run the recorder)`);
    continue;
  }
  const recording = readFileSync(file, 'utf8');
  let actual: string;
  try {
    actual = await runInFake(def, version.chrome);
  } catch (e) {
    failed++;
    console.log(`  ERROR    ${def.name}: ${(e as Error).stack}`);
    continue;
  }
  if (actual === recording) console.log(`  ok       ${def.name}`);
  else {
    failed++;
    const out = `${root}.fake-out/${def.name}.json`;
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, actual);
    console.log(`  DRIFT    ${def.name}`);
    if (process.env.DIFF) console.log(diffLines(recording, actual, Infinity));
    else console.log(`           compare: npx tsx tools/show.ts ${def.name} vs ACTUAL=1 npx tsx tools/show.ts ${def.name}`);
  }
}
console.log(`match: ${failed ? `${failed} failing` : 'all match'}${missing ? `, ${missing} missing recordings` : ''} (Chrome ${version.chrome})`);
if (failed || missing) process.exitCode = 1;

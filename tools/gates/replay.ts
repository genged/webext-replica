/**
 * Replay gate: every case run against the fake must equal its golden trace, byte for byte.
 *   npx tsx tools/gates/replay.ts [prefix...]      DIFF=1 to print full diffs
 */
import { existsSync, readFileSync } from 'node:fs';
import { cases } from '../../cases/index.js';
import { replayCase } from '../../harness/replay.js';
import { readStamp } from '../stamp-lib.js';
import { diffLines } from '../diff.js';

const root = new URL('../..', import.meta.url).pathname;
const stamp = readStamp(`${root}goldens`);
const filters = process.argv.slice(2);
let failed = 0;
let missing = 0;
for (const def of cases) {
  if (filters.length && !filters.some((f) => def.name.startsWith(f))) continue;
  const file = `${root}goldens/traces/${def.name}.json`;
  if (!existsSync(file)) {
    missing++;
    console.log(`  MISSING  ${def.name} (no golden: run the mandrel)`);
    continue;
  }
  const golden = readFileSync(file, 'utf8');
  let actual: string;
  try {
    actual = await replayCase(def, stamp.chrome);
  } catch (e) {
    failed++;
    console.log(`  ERROR    ${def.name}: ${(e as Error).stack}`);
    continue;
  }
  if (actual === golden) console.log(`  ok       ${def.name}`);
  else {
    failed++;
    console.log(`  DRIFT    ${def.name}`);
    console.log(diffLines(golden, actual, process.env.DIFF ? Infinity : 40));
  }
}
console.log(`replay: ${failed ? `${failed} failing` : 'all match'}${missing ? `, ${missing} missing goldens` : ''} (Chrome ${stamp.chrome})`);
if (failed || missing) process.exitCode = 1;

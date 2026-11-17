/** The replay gate, as a test: every case against the fake equals its golden trace. */
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { cases } from '../cases/index.js';
import { replayCase } from '../harness/replay.js';
import { readStamp } from '../tools/stamp-lib.js';

const root = new URL('..', import.meta.url).pathname;
const stamp = readStamp(`${root}goldens`);

for (const def of cases) {
  test(`replay ${def.name}`, async () => {
    const golden = readFileSync(`${root}goldens/traces/${def.name}.json`, 'utf8');
    expect(await replayCase(def, stamp.chrome)).toBe(golden);
  });
}

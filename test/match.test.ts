/** The match gate, as a test: every case against the fake equals its recording. */
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { cases } from '../cases/index.js';
import { runInFake } from '../harness/run-fake.js';
import { readVersion } from '../tools/recordings-lib.js';

const root = new URL('..', import.meta.url).pathname;
const version = readVersion(`${root}recordings`);

for (const def of cases) {
  test(`matches ${def.name}`, async () => {
    const recording = readFileSync(`${root}recordings/${def.name}.json`, 'utf8');
    expect(await runInFake(def, version.chrome)).toBe(recording);
  });
}

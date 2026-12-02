/** After every shard: drop recordings whose case no longer exists, then rewrite chrome-version.json. */
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cases } from '../cases/index.js';
import { VERSION_FILE, versionFileFor } from '../tools/recordings-lib.js';
import { VERSION_OUT } from './shards.js';

const root = new URL('..', import.meta.url).pathname;
const recordings = join(root, 'recordings');
const names = new Set(cases.map((c) => c.name));
const chromeVersion = readFileSync(join(root, '.recorder-raw', VERSION_OUT), 'utf8');

const walk = (d: string, acc: string[] = []) => {
  for (const f of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, f.name);
    if (f.isDirectory()) walk(p, acc);
    else if (f.name.endsWith('.json') && f.name !== VERSION_FILE) acc.push(p);
  }
  return acc;
};
for (const f of walk(recordings)) {
  const n = f.slice(recordings.length + 1, -'.json'.length);
  if (!names.has(n)) { rmSync(f); console.log(`  removed  ${n}`); }
}
writeFileSync(join(recordings, VERSION_FILE), versionFileFor(recordings, chromeVersion));

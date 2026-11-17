/**
 * Vendors Chromium's extension API schemas for the recorded Chrome version.
 *   npx tsx tools/fetch-schemas.ts [version]
 * Used by the fake's argument validation and by the coverage gate.
 */
import { writeFileSync } from 'node:fs';
import { readVersion } from './recordings-lib.js';
import { convertWebIdl } from './webidl.js';

const root = new URL('..', import.meta.url).pathname;
const version = process.argv[2] ?? readVersion(root + 'recordings').chrome;
/**
 * Chromium moves schemas between directories and from .json to .webidl over releases
 * (permissions moved to extensions/common/api in 157), so each namespace tries every
 * known location and uses the first that exists at this version.
 */
const DIRS = ['chrome/common/extensions/api', 'extensions/common/api'];
const NAMESPACES = ['tabs', 'windows', 'storage', 'runtime', 'action', 'permissions', 'alarms', 'notifications'];
const candidates = (ns: string) => DIRS.flatMap((d) => [`${d}/${ns}.json`, `${d}/${ns}.webidl`, `${d}/${ns}.idl`]);
const stripComments = (s: string) => s.replace(/^\s*\/\/.*$/gm, '');
for (const ns of NAMESPACES) {
  let found = false;
  for (const path of candidates(ns)) {
    const url = `https://raw.githubusercontent.com/chromium/chromium/${version}/${path}`;
    const res = await fetch(url);
    if (res.status === 404) continue;
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    if (path.endsWith('.idl')) throw new Error(`${url}: legacy .idl schemas are not supported; add a converter`);
    const text = await res.text();
    const json = path.endsWith('.webidl') ? [convertWebIdl(ns, text)] : JSON.parse(stripComments(text));
    writeFileSync(`${root}schemas/${ns}.json`, JSON.stringify({ source: url, schema: json }, null, 1) + '\n');
    console.log(`schemas/${ns}.json  <- ${path}`);
    found = true;
    break;
  }
  if (!found) throw new Error(`no schema for ${ns} at Chromium ${version} (tried ${candidates(ns).join(', ')})`);
}

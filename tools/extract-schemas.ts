/**
 * Vendors Chromium's extension API schemas from a Chrome binary.
 *   CHROME_PATH=<chrome> npx tsx tools/extract-schemas.ts [version]
 *
 * Chrome compiles every API schema into its binary as a JSON string (generated_schemas.cc).
 * Those are the schemas Chrome itself validates arguments against, exactly at the version
 * that made the recordings, so they are a better source than Chromium's source tree: no
 * .json/.webidl/.idl formats to convert, no moved files, no network. The compiler
 * qualifies type IDs (`tabs.Tab`); own-namespace prefixes are removed so references read
 * as in the source (`Tab`). Used by the fake's argument validation and the coverage gate.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { readVersion } from './recordings-lib.js';

const root = new URL('..', import.meta.url).pathname;
const version = process.argv[2] ?? readVersion(root + 'recordings').chrome;
const chromePath = process.env.CHROME_PATH;
if (!chromePath) throw new Error('set CHROME_PATH to a Chrome for Testing binary at ' + version);

/** The namespaces the fake implements or exposes with real argument validation. */
export const NAMESPACES = [
  'tabs', 'windows', 'storage', 'runtime', 'action', 'permissions', 'alarms', 'notifications',
  'tabGroups', 'webNavigation', 'i18n', 'contextMenus', 'scripting', 'commands', 'sidePanel', 'offscreen',
  'cookies', 'bookmarks', 'history', 'downloads', 'sessions', 'identity', 'idle', 'declarativeNetRequest',
  'webRequest', 'userScripts', 'extensionTypes', 'extension',
  'management', 'topSites', 'browsingData', 'omnibox', 'readingList', 'contentSettings', 'privacy', 'types',
];

const reported = execFileSync(chromePath, ['--version'], { encoding: 'utf8' }).trim();
if (!reported.includes(version)) throw new Error(`${chromePath} is "${reported}", not ${version}`);

/** Every `{"namespace":"…",…}` NUL-terminated JSON string in the binary. */
function compiledSchemas(bin: Buffer): Map<string, any> {
  const out = new Map<string, any>();
  const marker = Buffer.from('{"namespace":"');
  for (let at = bin.indexOf(marker); at !== -1; at = bin.indexOf(marker, at + 1)) {
    const end = bin.indexOf(0, at);
    try {
      const schema = JSON.parse(bin.subarray(at, end).toString('utf8'));
      out.set(schema.namespace, schema);
    } catch {
      // a marker inside some other string; not a schema
    }
  }
  return out;
}

/** Remove the compiler's `ns.` prefix from the namespace's own type IDs and references. */
function unqualify(ns: string, v: any): any {
  if (Array.isArray(v)) return v.map((x) => unqualify(ns, x));
  if (!v || typeof v !== 'object') return v;
  const o: any = {};
  for (const [k, x] of Object.entries(v)) {
    o[k] = (k === 'id' || k === '$ref') && typeof x === 'string' && x.startsWith(ns + '.') ? x.slice(ns.length + 1) : unqualify(ns, x);
  }
  return o;
}

const all = compiledSchemas(readFileSync(chromePath));
if (!all.size) throw new Error(`no compiled API schemas found in ${chromePath}`);
for (const ns of NAMESPACES) {
  const schema = all.get(ns);
  if (!schema) throw new Error(`Chrome ${version} has no compiled schema for ${ns}`);
  const source = `Chrome ${version} (compiled API schemas)`;
  writeFileSync(`${root}schemas/${ns}.json`, JSON.stringify({ source, schema: [unqualify(ns, schema)] }, null, 1) + '\n');
  console.log(`schemas/${ns}.json`);
}

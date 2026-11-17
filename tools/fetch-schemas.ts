/**
 * Vendors Chromium's extension API schemas for the recorded Chrome version.
 *   npx tsx tools/fetch-schemas.ts [version]
 * Used by the fake's argument validation and by the coverage gate.
 */
import { readFileSync, writeFileSync } from 'node:fs';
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
const NAMESPACES = [
  'tabs', 'windows', 'storage', 'runtime', 'action', 'permissions', 'alarms', 'notifications',
  'tabGroups', 'webNavigation', 'i18n', 'contextMenus', 'scripting', 'commands', 'sidePanel', 'offscreen',
  'cookies', 'bookmarks', 'history', 'downloads', 'sessions', 'identity', 'idle', 'declarativeNetRequest',
  'webRequest', 'userScripts',
];

/** Where each schema was last time (schemas/<ns>.json records its source): try that first. */
function previousPath(ns: string): string | undefined {
  try {
    const src: string = JSON.parse(readFileSync(`${root}schemas/${ns}.json`, 'utf8')).source;
    return src.replace(/^https:\/\/[^/]+\/chromium\/chromium\/[^/]+\//, '').replace(/^https:\/\/chromium\.googlesource\.com\/chromium\/src\/\+\/[^/]+\//, '').replace(/\?format=TEXT$/, '');
  } catch {
    return undefined;
  }
}
/** Chromium names schema files in snake_case: tabGroups -> tab_groups.json. */
const snake = (ns: string) => ns.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
const candidates = (ns: string) => {
  const names = [...new Set([ns, snake(ns)])];
  const all = DIRS.flatMap((d) => names.flatMap((n) => [`${d}/${n}.json`, `${d}/${n}.webidl`, `${d}/${n}.idl`]));
  const prev = previousPath(ns);
  return prev && all.includes(prev) ? [prev, ...all.filter((p) => p !== prev)] : all;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;

/**
 * Fetch one file at a Chromium version: its text, or null if it doesn't exist there.
 * Anonymous raw.githubusercontent.com answers 404 reliably, but GitHub-hosted runners share
 * IPs and get rate-limited (429). Then: the REST API with the workflow's token (a
 * repo-scoped token gets 404s from raw.githubusercontent.com for other repos, but the API
 * serves public repos to it), then Chromium's own source host.
 */
async function fetchSource(version: string, path: string): Promise<{ url: string; text: string } | null> {
  const raw = `https://raw.githubusercontent.com/chromium/chromium/${version}/${path}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(raw);
    if (res.status === 404) return null;
    if (res.ok) return { url: raw, text: await res.text() };
    if (res.status !== 429 && res.status < 500) throw new Error(`${raw}: ${res.status}`);
    if (token) {
      const api = `https://api.github.com/repos/chromium/chromium/contents/${path}?ref=${version}`;
      const r = await fetch(api, { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github.raw+json', 'x-github-api-version': '2022-11-28' } });
      if (r.ok) return { url: raw, text: await r.text() };
      if (r.status === 404) {
        // The API's 404 is trustworthy for a public repo, unlike raw with a scoped token.
        return null;
      }
    }
    const retryAfter = Number(res.headers.get('retry-after'));
    await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 3000 * 2 ** attempt);
  }
  const gitiles = `https://chromium.googlesource.com/chromium/src/+/refs/tags/${version}/${path}?format=TEXT`;
  const res = await fetch(gitiles);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${raw} is rate-limited, and ${gitiles} answered ${res.status}`);
  return { url: raw, text: Buffer.from(await res.text(), 'base64').toString('utf8') };
}

const stripComments = (s: string) => s.replace(/^\s*\/\/.*$/gm, '');
for (const ns of NAMESPACES) {
  let found = false;
  for (const path of candidates(ns)) {
    if (path.endsWith('.idl') && !process.env.ALLOW_IDL) {
      // Report legacy .idl files instead of silently skipping them.
      const got = await fetchSource(version, path);
      await sleep(250);
      if (got) throw new Error(`${ns}: Chromium ${version} has it only as legacy .idl (${path}); add a converter`);
      continue;
    }
    const got = await fetchSource(version, path);
    await sleep(1500); // pace requests: shared runner IPs are rate-limited
    if (!got) continue;
    const json = path.endsWith('.webidl') ? [convertWebIdl(ns, got.text)] : JSON.parse(stripComments(got.text));
    writeFileSync(`${root}schemas/${ns}.json`, JSON.stringify({ source: got.url, schema: json }, null, 1) + '\n');
    console.log(`schemas/${ns}.json  <- ${path}`);
    found = true;
    break;
  }
  if (!found) throw new Error(`no schema for ${ns} at Chromium ${version} (tried ${candidates(ns).join(', ')})`);
}

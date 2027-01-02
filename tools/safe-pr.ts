/**
 * Is a branch safe to merge without a person? Prints why not, and exits 1. Exits 2 when it
 * only has to wait: a dependency it updates to is too new.
 *
 *   npx tsx tools/safe-pr.ts [base] [head]     # defaults: origin/main, HEAD
 *
 * Run it from main against the PR's head (git fetch origin pull/<n>/head, then pass FETCH_HEAD),
 * not from the PR's own checkout: the PR may predate this script, or change it.
 *
 * Only the mechanical half: the PR reviewer schedule also needs every CI check green and its
 * own reading of the diff before it merges. The rules are in tools/safe-pr-lib.ts. For a
 * dependency update it asks the npm registry for publish dates and advisories.
 */
import { execFileSync } from 'node:child_process';
import { changedPackages, MANIFESTS, tooNew, type Manifests, type PackageChange, type Registry } from './safe-pr-deps.js';
import { check, type FileChange } from './safe-pr-lib.js';

const base = process.argv[2] ?? 'origin/main';
const head = process.argv[3] ?? 'HEAD';
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
const range = `${base}...${head}`;

const counts = new Map<string, [number, number]>();
for (const line of git('diff', '--numstat', '--no-renames', range).split('\n').filter(Boolean)) {
  const [a, r, path] = line.split('\t');
  counts.set(path, [Number(a) || 0, Number(r) || 0]);
}
const files: FileChange[] = git('diff', '--name-status', '--no-renames', range)
  .split('\n')
  .filter(Boolean)
  .map((line) => {
    const [status, path] = line.split('\t');
    const [added, removed] = counts.get(path) ?? [0, 0];
    return { path, status, added, removed };
  });

const addedLines = git('diff', '-U0', '--no-renames', range, '--', 'cases', 'src/fake', 'test')
  .split('\n')
  .filter((l) => l.startsWith('+') && !l.startsWith('+++'))
  .map((l) => l.slice(1));

const untested = (ref: string) => {
  try {
    return JSON.parse(git('show', `${ref}:untested-options.json`));
  } catch {
    return {};
  }
};
const mergeBase = git('merge-base', base, head).trim();

const editedCases = Object.fromEntries(
  files
    .filter((f) => f.status === 'M' && /^cases\/.+\.case\.ts$/.test(f.path))
    .map((f) => [f.path, { before: git('show', `${mergeBase}:${f.path}`), after: git('show', `${head}:${f.path}`) }]),
);
const manifestsAt = (ref: string): Manifests => ({
  pkg: JSON.parse(git('show', `${ref}:package.json`)),
  lock: JSON.parse(git('show', `${ref}:package-lock.json`)),
});
const manifests = files.some((f) => MANIFESTS.has(f.path) && f.status === 'M') ? { before: manifestsAt(mergeBase), after: manifestsAt(head) } : undefined;

const problems = check({ files, addedLines, untestedBefore: untested(mergeBase), untestedAfter: untested(head), editedCases, manifests });
if (problems.length) {
  console.log(`Not safe to merge unattended (${problems.length}):`);
  for (const p of problems) console.log(`  ✗ ${p}`);
  process.exit(1);
}
if (manifests) {
  const changes = changedPackages(manifests.before.lock, manifests.after.lock).filter((c) => c.after && c.after !== c.before);
  const registry = await askRegistry(changes);
  for (const [id, { fixes }] of Object.entries(registry)) if (fixes.length) console.log(`${id} fixes ${fixes.join(', ')}`);
  const waits = tooNew(changes, registry, Date.now());
  if (waits.length) {
    console.log(`Not yet (${waits.length}):`);
    for (const w of waits) console.log(`  … ${w}`);
    process.exit(2);
  }
}
console.log(`Safe to merge unattended: ${files.length} files, within the rules of tools/safe-pr-lib.ts.`);

async function askRegistry(changes: PackageChange[]): Promise<Record<string, Registry>> {
  const npm = 'https://registry.npmjs.org';
  const json = async (url: string, init?: RequestInit): Promise<any> => {
    const res = await fetch(url, init);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return res.json();
  };
  // The advisories that affect these versions, by package.
  const advisories = async (version: 'before' | 'after') => {
    const body: Record<string, string[]> = {};
    for (const c of changes) if (c[version]) (body[c.name] ??= []).push(c[version]);
    const found = await json(`${npm}/-/npm/v1/security/advisories/bulk`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return (name: string): string[] => (found[name] ?? []).map((x: { url: string }) => x.url.split('/').pop());
  };
  const [old, now] = [await advisories('before'), await advisories('after')];
  const out: Record<string, Registry> = {};
  for (const { name, after } of changes) {
    const { time } = await json(`${npm}/${name.replace('/', '%2f')}`);
    out[`${name}@${after}`] = { published: time?.[after!], fixes: old(name).filter((id) => !now(name).includes(id)) };
  }
  return out;
}

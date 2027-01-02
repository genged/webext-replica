/**
 * The package.json half of tools/safe-pr-lib.ts: a PR that changes package.json or
 * package-lock.json may merge without a person only as one of two kinds.
 *
 *  - dependencies: patch and minor updates of devDependencies, and of what they pull in
 *  - release: the version, one patch or minor step up. Merging publishes nothing: the npm
 *    environment and npm itself each still need a maintainer's approval (release.yml)
 *
 * Runtime dependencies reach every user, so they always go to a person.
 */
import { isDeepStrictEqual } from 'node:util';

type Obj = Record<string, any>;
export type Manifests = { pkg: Obj; lock: Obj };
export type PackageChange = { path: string; name: string; before?: string; after?: string };
/** What the npm registry says about a changed package. */
export type Registry = {
  /** When the new version was published (ISO), if npm knows it. */
  published?: string;
  /** Advisories that affect the old version and not the new one. */
  fixes: string[];
};

/** How old a version must be: most malicious releases are found and pulled within days. */
export const MIN_AGE_DAYS = 7;

export const MANIFESTS = new Set(['package.json', 'package-lock.json']);
const RELEASE_FILES = new Set([...MANIFESTS, 'README.md', 'CHANGELOG.md']);

const without = (o: Obj, ...keys: string[]): Obj => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
const same = (a: unknown, b: unknown) => isDeepStrictEqual(a, b);

/** Every package whose lockfile entry differs, except the repository's own. */
export function changedPackages(before: Obj, after: Obj): PackageChange[] {
  const a: Obj = before.packages ?? {};
  const b: Obj = after.packages ?? {};
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((path) => path !== '' && !same(a[path], b[path]))
    .map((path) => ({ path, name: path.split('node_modules/').pop()!, before: a[path]?.version, after: b[path]?.version }));
}

export function checkManifests(files: string[], before: Manifests, after: Manifests): string[] {
  return before.pkg.version === after.pkg.version ? checkDependencies(files, before, after) : checkRelease(files, before, after);
}

function checkRelease(files: string[], before: Manifests, after: Manifests): string[] {
  const problems = files.filter((f) => !RELEASE_FILES.has(f)).map((f) => `${f}: not part of a release`);
  const version: string = after.pkg.version;
  if (!isNextVersion(before.pkg.version, version)) problems.push(`package.json: ${before.pkg.version} to ${version} is not the next patch or minor version`);
  if (!same(without(before.pkg, 'version'), without(after.pkg, 'version'))) problems.push('package.json: a release changes more than the version');
  const bumped = structuredClone(before.lock);
  bumped.version = version;
  bumped.packages[''].version = version;
  if (!same(bumped, after.lock)) problems.push('package-lock.json: a release changes more than the version');
  return problems;
}

function checkDependencies(files: string[], before: Manifests, after: Manifests): string[] {
  const problems = files.filter((f) => !MANIFESTS.has(f)).map((f) => `${f}: changes along with dependencies`);
  if (!same(without(before.pkg, 'devDependencies'), without(after.pkg, 'devDependencies'))) problems.push('package.json: changes more than devDependencies');
  const old: Obj = before.pkg.devDependencies ?? {};
  const now: Obj = after.pkg.devDependencies ?? {};
  for (const name of new Set([...Object.keys(old), ...Object.keys(now)])) {
    if (old[name] === now[name]) continue;
    if (!old[name] || !now[name]) problems.push(`${name}: ${now[name] ? 'added to' : 'removed from'} devDependencies`);
    else if (!isCompatible(old[name], now[name])) problems.push(`${name}: ${old[name]} to ${now[name]} is not a patch or minor update`);
  }

  const a: Obj = before.lock.packages;
  const b: Obj = after.lock.packages;
  if (
    !same(without(before.lock, 'packages'), without(after.lock, 'packages')) ||
    !same(without(a[''], 'devDependencies'), without(b[''], 'devDependencies')) ||
    !same(b[''].devDependencies, after.pkg.devDependencies)
  ) {
    problems.push("package-lock.json: the repository's own entry changes more than devDependencies");
  }
  for (const { path, name, after: version } of changedPackages(before.lock, after.lock)) {
    if ((a[path] && !a[path].dev) || (b[path] && !b[path].dev)) problems.push(`${path}: reaches users, not only development`);
    if (!b[path]) continue;
    const expected = `https://registry.npmjs.org/${name}/-/${name.split('/').pop()}-${version}.tgz`;
    if (b[path].resolved !== expected || b[path].name || !/^sha512-/.test(b[path].integrity ?? '')) problems.push(`${path}: not the npm registry's ${name}@${version}`);
    if (b[path].hasInstallScript && !a[path]?.hasInstallScript) problems.push(`${path}: new install script`);
  }
  return problems;
}

/** Changed packages too new to merge yet. A version that fixes an advisory needn't wait. */
export function tooNew(changes: PackageChange[], registry: Record<string, Registry>, now: number): string[] {
  const waits: string[] = [];
  for (const c of changes) {
    if (!c.after || c.after === c.before) continue;
    const id = `${c.name}@${c.after}`;
    const info = registry[id];
    if (info?.fixes.length) continue;
    const age = (now - Date.parse(info?.published ?? '')) / 86_400_000;
    // Not "age < MIN": an unknown date is NaN, which must wait too.
    if (!(age >= MIN_AGE_DAYS)) waits.push(`${id}: ${info?.published ? `published ${info.published.slice(0, 10)}, needs ${MIN_AGE_DAYS} days` : 'npm has no publish date for it'}`);
  }
  return [...new Set(waits)];
}

const parse = (v: string, prefix: RegExp) => {
  const m = prefix.exec(v);
  return m ? { range: m[1], n: [Number(m[2]), Number(m[3]), Number(m[4])] } : undefined;
};
const RANGE = /^([\^~]?)(\d+)\.(\d+)\.(\d+)$/;
const compare = (x: number[], y: number[]) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2];

/** A newer version in the same range style that a caret would allow: below 1.0 a minor can break. */
function isCompatible(from: string, to: string) {
  const a = parse(from, RANGE);
  const b = parse(to, RANGE);
  if (!a || !b || a.range !== b.range || compare(b.n, a.n) <= 0) return false;
  return a.n[0] === b.n[0] && (a.n[0] > 0 || a.n[1] === b.n[1]);
}

function isNextVersion(from: string, to: string) {
  const a = parse(from, RANGE);
  if (!a || a.range) return false;
  const [major, minor, patch] = a.n;
  return to === `${major}.${minor + 1}.0` || to === `${major}.${minor}.${patch + 1}`;
}

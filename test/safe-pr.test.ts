import { describe, expect, it } from 'vitest';
import { changedPackages, tooNew, type Manifests } from '../tools/safe-pr-deps.js';
import { check, MAX_FAKE_LINES, type Input } from '../tools/safe-pr-lib.js';

// The file list of #39 (cookies.getAll filters), a gap PR that was merged by a person.
const gapPr = (): Input => ({
  files: [
    { path: 'SPEC.md', status: 'M', added: 1, removed: 1 },
    { path: 'cases/cookies/get-all-filters.case.ts', status: 'A', added: 43, removed: 0 },
    { path: 'cases/index.ts', status: 'M', added: 178, removed: 177 },
    { path: 'recordings/chrome-version.json', status: 'M', added: 2, removed: 2 },
    { path: 'recordings/cookies/get-all-filters.json', status: 'A', added: 729, removed: 0 },
    { path: 'src/fake/profile.ts', status: 'M', added: 2, removed: 0 },
    { path: 'src/generated/status.ts', status: 'M', added: 1, removed: 0 },
    { path: 'untested-options.json', status: 'M', added: 0, removed: 5 },
  ],
  addedLines: ["  await chrome.cookies.getAll({ path: '/a' });"],
  untestedBefore: { 'cookies.getAll': ['path', 'secure', 'session'], 'cookies.set': ['sameSite'] },
  untestedAfter: { 'cookies.set': ['sameSite'] },
});

describe('safe-pr', () => {
  it('passes a PR that only adds a case, its recording and a small replica fix', () => {
    expect(check(gapPr())).toEqual([]);
  });

  it('refuses changes to what counts as a match', () => {
    for (const path of ['harness/normalize.ts', 'tools/gates/match.ts', '.github/workflows/ci.yml', 'recorder/run.ts', 'schemas/tabs.json', 'tools/safe-pr-lib.ts', 'tools/chrome-update-summary.ts', 'AGENTS.md', 'test/match.test.ts', 'src/control/index.ts']) {
      const input = gapPr();
      input.files.push({ path, status: 'M', added: 1, removed: 1 });
      expect(check(input)).toEqual([`${path}: outside cases/, recordings/, src/fake/, new unit tests, docs and generated files`]);
    }
  });

  it('passes a new unit test, but not a fixture or an edited test', () => {
    // #65 added test/image.test.ts for the images its replica code makes.
    const input = gapPr();
    input.files.push({ path: 'test/image.test.ts', status: 'A', added: 21, removed: 0 });
    expect(check(input)).toEqual([]);
    input.files.push({ path: 'test/fixtures/ext/new.json', status: 'A', added: 1, removed: 0 });
    input.files.push({ path: 'test/options.test.ts', status: 'M', added: 0, removed: 9 });
    expect(check(input)).toEqual([
      'test/fixtures/ext/new.json: outside cases/, recordings/, src/fake/, new unit tests, docs and generated files',
      'test/options.test.ts: outside cases/, recordings/, src/fake/, new unit tests, docs and generated files',
    ]);
  });

  it('refuses editing or deleting existing cases and recordings', () => {
    const input = gapPr();
    input.files.push({ path: 'recordings/tabs/query.json', status: 'M', added: 3, removed: 3 });
    input.files.push({ path: 'cases/tabs/query.case.ts', status: 'D', added: 0, removed: 20 });
    expect(check(input)).toEqual([
      'recordings/tabs/query.json: an existing recording is modified (only new ones merge unattended)',
      'cases/tabs/query.case.ts: an existing case is deleted (only new ones merge unattended)',
    ]);
  });

  it('refuses replica changes that reach too far', () => {
    // #40 touched five files in src/fake/, including shared content-script timing.
    const input = gapPr();
    for (const f of ['browser', 'chrome', 'content', 'match-pattern', 'scripting']) input.files.push({ path: `src/fake/${f}.ts`, status: 'M', added: 40, removed: 5 });
    const problems = check(input);
    expect(problems).toContain('touches 6 files in src/fake/ (at most 3)');
    expect(problems).toContain(`changes 227 lines in src/fake/ (at most ${MAX_FAKE_LINES})`);
  });

  it('refuses skipped or focused tests, and new untested options', () => {
    const input = gapPr();
    input.addedLines.push("it.skip('flaky', () => {})");
    input.untestedAfter['tabs.query'] = ['audible'];
    expect(check(input)).toEqual(["adds a skipped or focused test: it.skip('flaky', () => {})", 'untested-options.json: adds tabs.query audible']);
  });
});

describe('safe-pr: edited cases', () => {
  // cases/permissions/request-gesture.case.ts, edited by #86.
  const before = `export default defineCase('permissions/request-gesture', async (chrome, t) => {
  await chrome.permissions.getAll();
}, {
  extension: 'minimal',
  coversOptions: { 'permissions.request': ['permissions.origins'] },
});`;
  const edit = (after: string): Input => ({
    files: [{ path: 'cases/a.case.ts', status: 'M', added: 1, removed: 0 }],
    addedLines: [],
    untestedBefore: {},
    untestedAfter: {},
    editedCases: { 'cases/a.case.ts': { before, after } },
  });

  it('passes an added freshProfile and a changed body', () => {
    expect(check(edit(before.replace("'minimal',", "'minimal',\n  // Why.\n  freshProfile: true,")))).toEqual([]);
    expect(check(edit(before.replace('getAll();', 'getAll();\n  await t.settle();')))).toEqual([]);
  });

  it('refuses options that claim evidence or loosen the comparison', () => {
    const fresh = before.replace("'minimal',", "'minimal', freshProfile: true,");
    expect(check(edit(before.replace("['permissions.origins']", "['permissions.origins', 'permissions.permissions']")))).toEqual(["cases/a.case.ts: changes the case's coversOptions"]);
    expect(check(edit(before.replace("'minimal',", "'minimal', ordering: { perTab: ['tabs.onUpdated'] }, runs: 1,")))).toEqual(["cases/a.case.ts: changes the case's ordering", "cases/a.case.ts: changes the case's runs"]);
    expect(check(edit(before.replace("'minimal',", "'minimal', ...more,")))).toEqual(["cases/a.case.ts: can't compare the case's options"]);
    const removed = edit(before);
    removed.editedCases!['cases/a.case.ts'].before = fresh;
    expect(check(removed)).toEqual(["cases/a.case.ts: changes the case's freshProfile"]);
  });
});

describe('safe-pr: docs and tools', () => {
  it('passes edits to docs and tools only people run', () => {
    const files = ['README.md', 'ARCHITECTURE.md', 'bench/run.ts', 'tools/show.ts'].map((path) => ({ path, status: 'M', added: 1, removed: 1 }));
    expect(check({ files, addedLines: [], untestedBefore: {}, untestedAfter: {} })).toEqual([]);
  });
});

describe('safe-pr: package.json', () => {
  const entry = (name: string, version: string, dev = true) => ({
    version,
    resolved: `https://registry.npmjs.org/${name}/-/${name.split('/').pop()}-${version}.tgz`,
    integrity: 'sha512-x',
    ...(dev ? { dev } : {}),
  });
  const base = (): Manifests => {
    const own = { version: '0.3.0', dependencies: { tldts: '7.5.5' }, devDependencies: { '@types/chrome': '^0.3.10', 'ts-jest': '^29.4.15' } };
    return {
      pkg: { name: 'webext-replica', scripts: { test: 'vitest run' }, ...own },
      lock: {
        version: '0.3.0',
        packages: {
          '': structuredClone(own),
          'node_modules/@types/chrome': entry('@types/chrome', '0.3.10'),
          'node_modules/cross-spawn': entry('cross-spawn', '7.0.6'),
          'node_modules/tldts': entry('tldts', '7.5.5', false),
          'node_modules/ts-jest': entry('ts-jest', '29.4.15'),
        },
      },
    };
  };
  const pr = (change: (m: Manifests) => void, extra: string[] = []): Input => {
    const after = base();
    change(after);
    const files = ['package.json', 'package-lock.json', ...extra].map((path) => ({ path, status: 'M', added: 1, removed: 1 }));
    return { files, addedLines: [], untestedBefore: {}, untestedAfter: {}, manifests: { before: base(), after } };
  };
  const bump = (m: Manifests, name: string, version: string) => {
    m.pkg.devDependencies[name] = m.lock.packages[''].devDependencies[name] = `^${version}`;
    m.lock.packages[`node_modules/${name}`] = entry(name, version);
  };
  const release = (version: string) => (m: Manifests) => {
    m.pkg.version = m.lock.version = m.lock.packages[''].version = version;
  };

  it('passes patch and minor updates of dev dependencies, direct or not (#81)', () => {
    const input = pr((m) => {
      bump(m, 'ts-jest', '29.5.0');
      bump(m, '@types/chrome', '0.3.11');
      m.lock.packages['node_modules/cross-spawn'] = entry('cross-spawn', '7.1.2');
    });
    expect(check(input)).toEqual([]);
  });

  it('refuses major updates, new packages, runtime dependencies and scripts', () => {
    expect(check(pr((m) => bump(m, 'ts-jest', '30.0.0')))).toEqual(['ts-jest: ^29.4.15 to ^30.0.0 is not a patch or minor update']);
    expect(check(pr((m) => bump(m, '@types/chrome', '0.4.0')))).toEqual(['@types/chrome: ^0.3.10 to ^0.4.0 is not a patch or minor update']);
    expect(check(pr((m) => bump(m, 'left-pad', '1.0.0')))).toEqual(['left-pad: added to devDependencies']);
    expect(check(pr((m) => (m.lock.packages['node_modules/tldts'] = entry('tldts', '7.5.6'))))).toEqual(['node_modules/tldts: reaches users, not only development']);
    expect(check(pr((m) => (m.pkg.scripts.test = 'true')))).toEqual(['package.json: changes more than devDependencies']);
    expect(check(pr((m) => bump(m, 'ts-jest', '29.4.16'), ['src/fake/tabs.ts']))).toEqual(['src/fake/tabs.ts: changes along with dependencies']);
  });

  it('refuses a package from elsewhere, or with a new install script', () => {
    expect(check(pr((m) => (m.lock.packages['node_modules/cross-spawn'] = { ...entry('cross-spawn', '7.1.2'), resolved: 'https://example.com/x.tgz' })))).toEqual(["node_modules/cross-spawn: not the npm registry's cross-spawn@7.1.2"]);
    expect(check(pr((m) => (m.lock.packages['node_modules/cross-spawn'] = { ...entry('cross-spawn', '7.1.2'), hasInstallScript: true })))).toEqual(['node_modules/cross-spawn: new install script']);
  });

  it('waits until a version is a week old, unless it fixes an advisory', () => {
    const { before, after } = pr((m) => bump(m, 'ts-jest', '29.4.16')).manifests!;
    const changes = changedPackages(before.lock, after.lock);
    const at = (published: string | undefined, fixes: string[] = []) => tooNew(changes, { 'ts-jest@29.4.16': { published, fixes } }, Date.parse('2027-01-02T12:00:00Z'));
    expect(at('2026-12-26T09:51:32Z')).toEqual([]);
    expect(at('2026-12-28T00:00:00Z')).toEqual(['ts-jest@29.4.16: published 2026-12-28, needs 7 days']);
    expect(at('2026-12-28T00:00:00Z', ['GHSA-ghv9-86vm-4v8m'])).toEqual([]);
    expect(at(undefined)).toEqual(['ts-jest@29.4.16: npm has no publish date for it']);
  });

  it('passes a release that only steps the version (#84)', () => {
    expect(check(pr(release('0.4.0'), ['CHANGELOG.md', 'README.md']))).toEqual([]);
    expect(check(pr(release('0.3.1')))).toEqual([]);
  });

  it('refuses a major or skipped version, or a release that carries anything else', () => {
    expect(check(pr(release('1.0.0')))).toEqual(['package.json: 0.3.0 to 1.0.0 is not the next patch or minor version']);
    expect(check(pr(release('0.5.0')))).toEqual(['package.json: 0.3.0 to 0.5.0 is not the next patch or minor version']);
    expect(check(pr(release('0.4.0'), ['src/index.ts']))).toEqual(['src/index.ts: not part of a release']);
    const input = pr((m) => {
      release('0.4.0')(m);
      bump(m, 'ts-jest', '29.4.16');
    });
    expect(check(input)).toEqual(['package.json: a release changes more than the version', 'package-lock.json: a release changes more than the version']);
  });
});

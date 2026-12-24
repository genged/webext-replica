import { describe, expect, it } from 'vitest';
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
    for (const path of ['harness/normalize.ts', 'tools/gates/match.ts', '.github/workflows/ci.yml', 'recorder/run.ts', 'schemas/tabs.json', 'package.json', 'AGENTS.md', 'test/match.test.ts', 'src/control/index.ts']) {
      const input = gapPr();
      input.files.push({ path, status: 'M', added: 1, removed: 1 });
      expect(check(input)).toEqual([`${path}: outside cases/, recordings/, src/fake/, new unit tests and generated files`]);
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
      'test/fixtures/ext/new.json: outside cases/, recordings/, src/fake/, new unit tests and generated files',
      'test/options.test.ts: outside cases/, recordings/, src/fake/, new unit tests and generated files',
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

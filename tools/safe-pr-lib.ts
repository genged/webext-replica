/**
 * Which pull requests are safe to merge without a person: the mechanical half of the PR
 * reviewer's decision (tools/safe-pr.ts). A PR passes only if it adds evidence (new cases and
 * their recordings, new unit tests) and the replica code that matches it, and changes nothing
 * that decides what counts as a match. Everything else goes to a person.
 */

export type FileChange = {
  path: string;
  /** git's name-status letter: A added, M modified, D deleted, R renamed, … */
  status: string;
  added: number;
  removed: number;
};

export type Input = {
  files: FileChange[];
  /** Lines the PR adds under cases/, src/fake/ and test/, without the leading '+'. */
  addedLines: string[];
  /** untested-options.json on the base and on the PR. */
  untestedBefore: Record<string, string[]>;
  untestedAfter: Record<string, string[]>;
};

/** The most replica code an unattended merge may change, in added + removed lines. */
export const MAX_FAKE_LINES = 200;
/** The most files under src/fake/ an unattended merge may touch. */
export const MAX_FAKE_FILES = 3;

/** Written by the tools (npm run gen, the recorder): any content is fine, they are regenerated. */
const GENERATED = new Set(['cases/index.ts', 'recordings/chrome-version.json', 'SPEC.md', 'untested-options.json']);

export function check({ files, addedLines, untestedBefore, untestedAfter }: Input): string[] {
  const problems: string[] = [];
  let fakeLines = 0;
  let fakeFiles = 0;
  for (const f of files) {
    const p = f.path;
    if (GENERATED.has(p) || p.startsWith('src/generated/')) continue;
    if (p.startsWith('recordings/') || p.startsWith('cases/')) {
      // New evidence only. Changing an existing case or recording changes what an earlier
      // behavior was measured as: that is a Chrome update's job, or a person's.
      if (f.status !== 'A') problems.push(`${p}: an existing ${p.startsWith('cases/') ? 'case' : 'recording'} is ${describe(f.status)} (only new ones merge unattended)`);
      continue;
    }
    if (p.startsWith('src/fake/')) {
      fakeFiles++;
      fakeLines += f.added + f.removed;
      if (f.status === 'D') problems.push(`${p}: deleted`);
      continue;
    }
    // A new unit test only adds a check. Editing one, or a fixture, can remove a check.
    if (f.status === 'A' && /^test\/.+\.test\.ts$/.test(p)) continue;
    // harness/ (normalization), tools/ (gates), recorder/, schemas/, .github/, the rest of test/,
    // src/control/, package files, AGENTS.md, configs: they decide what counts as a match, or
    // reach every user.
    problems.push(`${p}: outside cases/, recordings/, src/fake/, new unit tests and generated files`);
  }
  if (fakeFiles > MAX_FAKE_FILES) problems.push(`touches ${fakeFiles} files in src/fake/ (at most ${MAX_FAKE_FILES})`);
  if (fakeLines > MAX_FAKE_LINES) problems.push(`changes ${fakeLines} lines in src/fake/ (at most ${MAX_FAKE_LINES})`);

  for (const line of addedLines) {
    if (/\.(skip|only|todo)\s*\(/.test(line)) problems.push(`adds a skipped or focused test: ${line.trim().slice(0, 100)}`);
  }

  // The list of untested options may only shrink.
  for (const [fn, options] of Object.entries(untestedAfter)) {
    const before = new Set(untestedBefore[fn] ?? []);
    for (const o of options) if (!before.has(o)) problems.push(`untested-options.json: adds ${fn} ${o}`);
  }
  return problems;
}

function describe(status: string) {
  return status === 'D' ? 'deleted' : status.startsWith('R') ? 'renamed' : 'modified';
}

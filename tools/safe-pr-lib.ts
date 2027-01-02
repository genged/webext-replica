/**
 * Which pull requests are safe to merge without a person: the mechanical half of the PR
 * reviewer's decision (tools/safe-pr.ts). A PR passes if it is one of these:
 *
 *  - evidence: new cases and their recordings, new unit tests, and the replica code that matches
 *  - an edited case whose recording stays the same (tools/safe-pr-case.ts)
 *  - documentation, and tools only people run
 *  - a dependency update or a release (tools/safe-pr-deps.ts)
 *
 * Nothing that decides what counts as a match, or what may merge, passes: that goes to a person.
 */
import { checkCaseEdit } from './safe-pr-case.js';
import { checkManifests, MANIFESTS, type Manifests } from './safe-pr-deps.js';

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
  /** The source of each modified case, by path. */
  editedCases?: Record<string, { before: string; after: string }>;
  /** package.json and package-lock.json, when the PR changes either. */
  manifests?: { before: Manifests; after: Manifests };
};

/** The most replica code an unattended merge may change, in added + removed lines. */
export const MAX_FAKE_LINES = 200;
/** The most files under src/fake/ an unattended merge may touch. */
export const MAX_FAKE_FILES = 3;

/** Written by the tools (npm run gen, the recorder): any content is fine, they are regenerated. */
const GENERATED = new Set(['cases/index.ts', 'recordings/chrome-version.json', 'SPEC.md', 'untested-options.json']);

/** AGENTS.md is missing on purpose: it holds the rules agents follow. */
const DOCS = new Set(['README.md', 'ARCHITECTURE.md', 'CHANGELOG.md']);
/** No gate, workflow or generator imports or runs these. */
const isManualTool = (path: string) => /^bench\/[^/]+\.ts$/.test(path) || path === 'tools/show.ts' || path === 'tools/first-diff.ts';

export function check({ files, addedLines, untestedBefore, untestedAfter, editedCases = {}, manifests }: Input): string[] {
  const problems: string[] = [];
  if (files.some((f) => MANIFESTS.has(f.path))) {
    for (const f of files) if (f.status !== 'M') problems.push(`${f.path}: ${describe(f.status)}`);
    if (!manifests) problems.push("package.json: can't be compared");
    else problems.push(...checkManifests(files.map((f) => f.path), manifests.before, manifests.after));
    return problems;
  }
  let fakeLines = 0;
  let fakeFiles = 0;
  for (const f of files) {
    const p = f.path;
    if (GENERATED.has(p) || p.startsWith('src/generated/')) continue;
    if (p.startsWith('recordings/') || p.startsWith('cases/')) {
      // Changing an existing recording changes what an earlier behavior was measured as: that
      // is a Chrome update's job, or a person's.
      const edit = f.status === 'M' ? editedCases[p] : undefined;
      if (edit) problems.push(...checkCaseEdit(p, edit.before, edit.after));
      else if (f.status !== 'A') problems.push(`${p}: an existing ${p.startsWith('cases/') ? 'case' : 'recording'} is ${describe(f.status)} (only new ones merge unattended)`);
      continue;
    }
    if (p.startsWith('src/fake/')) {
      fakeFiles++;
      fakeLines += f.added + f.removed;
      if (f.status === 'D') problems.push(`${p}: deleted`);
      continue;
    }
    if (f.status === 'M' && (DOCS.has(p) || isManualTool(p))) continue;
    // A new unit test only adds a check. Editing one, or a fixture, can remove a check.
    if (f.status === 'A' && /^test\/.+\.test\.ts$/.test(p)) continue;
    // harness/ (normalization), tools/ (gates), recorder/, schemas/, .github/, the rest of test/,
    // src/control/, package files, AGENTS.md, configs: they decide what counts as a match, or
    // reach every user.
    problems.push(`${p}: outside cases/, recordings/, src/fake/, new unit tests, docs and generated files`);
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

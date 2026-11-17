/**
 * Markdown summary for a chrome-update pull request: what Chrome changed between two versions.
 *
 *   npx tsx tools/chrome-update-summary.ts <old-version> <new-version> [base-ref]
 *
 * Compares each recording in the working tree with its version at `base-ref` (default HEAD,
 * i.e. before the re-record) call by call, and reports only the calls and events whose
 * result, error or events differ, with before and after. A behavior counts as changed only
 * if one of its own entries changed, not because it appears in a recording that changed.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { cases } from '../cases/index.js';
import type { TraceEntry } from '../harness/case.js';

const [from, to, base = 'HEAD'] = process.argv.slice(2);
const root = new URL('..', import.meta.url).pathname;
// GitHub rejects pull request bodies over 65,536 characters.
const LIMIT = 60_000;

const git = (...a: string[]) => execFileSync('git', a, { cwd: root, encoding: 'utf8' });

function oldRecording(name: string): { trace: TraceEntry[] } | undefined {
  try {
    return JSON.parse(git('show', `${base}:recordings/${name}.json`));
  } catch {
    return undefined; // a new case: nothing to compare with
  }
}

/** Calls and events in order, events right after the call they belong to. */
function flatten(trace: TraceEntry[]): TraceEntry[] {
  const out: TraceEntry[] = [];
  const walk = (e: TraceEntry) => {
    const { events, ...rest } = e;
    out.push(rest);
    events?.forEach(walk);
  };
  trace.forEach(walk);
  return out;
}

const show = (v: unknown) => (v === undefined || v === null ? '`undefined`' : '`' + JSON.stringify(v).slice(0, 160) + '`');
const outcome = (e: TraceEntry) => ('error' in e && e.error !== undefined ? { error: e.error } : { result: e.result });

interface Change {
  behavior: string;
  what: string;
  cases: Set<string>;
}
const changes = new Map<string, Change>();
const note = (behavior: string, what: string, c: string) => {
  const key = `${behavior}\n${what}`;
  (changes.get(key) ?? changes.set(key, { behavior, what, cases: new Set() }).get(key)!).cases.add(c);
};

const changedCases: string[] = [];
const newCases: string[] = [];
for (const def of cases) {
  const file = `${root}recordings/${def.name}.json`;
  if (!existsSync(file)) continue;
  const now = JSON.parse(readFileSync(file, 'utf8'));
  const before = oldRecording(def.name);
  if (!before) {
    newCases.push(def.name);
    continue;
  }
  const a = flatten(before.trace);
  const b = flatten(now.trace);
  if (JSON.stringify(a) === JSON.stringify(b)) continue;
  changedCases.push(def.name);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i];
    const y = b[i];
    if (JSON.stringify(x) === JSON.stringify(y)) continue;
    const name = (y ?? x)!.call ?? (y ?? x)!.event ?? `note "${(y ?? x)!.note}"`;
    if (!x || !y || (x.call ?? x.event ?? x.note) !== (y.call ?? y.event ?? y.note)) {
      // The sequence itself changed (an event appeared or disappeared): report it once, stop pairing.
      note(name, `the sequence of calls and events changed from here on (entry ${i + 1})`, def.name);
      break;
    }
    if (x.event) {
      note(name, `event arguments were ${show(x.args)}, now ${show(y.args)}`, def.name);
      continue;
    }
    if (x.note !== undefined) {
      note(name, `was ${show(x.value)}, now ${show(y.value)}`, def.name);
      continue;
    }
    const ox = outcome(x);
    const oy = outcome(y);
    const kind = 'error' in ox || 'error' in oy ? ('error' in ox && 'error' in oy ? 'error' : 'outcome') : 'result';
    const val = (o: Record<string, unknown>) => ('error' in o ? `error ${show(o.error)}` : `result ${show(o.result)}`);
    if (JSON.stringify(ox) !== JSON.stringify(oy)) note(name, kind === 'error' ? `error was ${show((ox as any).error)}, now ${show((oy as any).error)}` : kind === 'result' ? `result was ${show((ox as any).result)}, now ${show((oy as any).result)}` : `was ${val(ox)}, now ${val(oy)}`, def.name);
    else note(name, `arguments or validation changed`, def.name);
  }
}

const behaviors = new Set([...changes.values()].map((c) => c.behavior));
const lines: string[] = [];
const out = (s = '') => lines.push(s);
out(`# Chrome ${to} changed ${behaviors.size} behavior${behaviors.size === 1 ? '' : 's'}`);
out();
out(`The recorder re-recorded every case against Chrome for Testing ${to} (was ${from}).`);
out();
if (!changes.size) {
  out('No recording changed apart from the Chrome version. Merging this updates the version.');
} else {
  out('## What changed');
  out();
  for (const c of [...changes.values()].sort((p, q) => p.behavior.localeCompare(q.behavior))) {
    out(`- \`${c.behavior}\`: ${c.what} (${[...c.cases].map((x) => `\`${x}\``).join(', ')})`);
  }
  out();
  out(`## Recording diffs (${changedCases.length})`);
  out();
  for (const c of changedCases) {
    out(`<details><summary><code>${c}</code></summary>`);
    out();
    out('```diff');
    out(git('diff', '-U2', base, '--', `recordings/${c}.json`).split('\n').slice(4, 80).join('\n'));
    out('```');
    out('</details>');
    out();
  }
}
if (newCases.length) {
  out(`New recordings: ${newCases.map((c) => `\`${c}\``).join(', ')}.`);
  out();
}
out('## Hand this to an agent');
out();
out('A maintainer starts the work: comment `@codex` on this PR (Codex cloud), or check out the branch and run `codex` locally, with:');
out();
out('> Chrome changed the behaviors listed above. Follow AGENTS.md: change `src/fake/**` and SPEC.md until `npm run check` and `npx vitest run` pass. Never edit `recordings/`.');

let body = lines.join('\n');
if (body.length > LIMIT) body = body.slice(0, LIMIT) + '\n\n… (truncated: see the recordings diff in this PR)';
console.log(body);

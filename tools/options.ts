/**
 * Option coverage: every option and enum value Chrome's schemas give the verified functions,
 * and whether a recording has a call that used it and succeeded. "Verified" alone only says
 * a recording calls the function.
 *
 *   npm run options                      # totals per namespace
 *   npm run options -- tabs.query        # the untested options of functions with this prefix
 *   npm run options -- --prune           # drop entries from untested-options.json that are now tested
 *
 * The coverage gate requires every untested option to be in untested-options.json. Nothing
 * adds entries to it: accepting an untested option is an edit someone makes and reviews.
 *
 * Calls made in t.quiet or by a real click aren't in the trace: their cases declare the
 * options with coversOptions.
 *
 * What this doesn't see: errors a callback gets in runtime.lastError (contextMenus.create), combinations of options, values other than enums (a boolean counts
 * once it's used, whichever value), results, numeric limits, and arguments to addListener
 * (webRequest filters), which recordings don't hold.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { cases } from '../cases/index.js';
import type { Json, TraceEntry } from '../harness/case.js';
import { schemas } from '../src/generated/schemas.js';
import { align, declaredOptions, functionSchema, optionsIn, type FunctionSchema, type Schemas } from '../src/fake/options.js';
import { parseSpec } from './gen-status.js';
import { writeUntested } from './gen-untested.js';
import { ignoredOptions } from '../src/fake/ignored-options.js';
import { recordingFiles } from './recordings-lib.js';

const root = new URL('..', import.meta.url).pathname;
export const UNTESTED_FILE = 'untested-options.json';

/** The options one recorded call used. None if it failed: that doesn't show the option works. */
export function usedOptions(f: FunctionSchema, call: TraceEntry, all: Schemas = schemas): Set<string> {
  if (call.error !== undefined) return new Set();
  return optionsIn(f, align(f, call.args ?? [], all) ?? [], all);
}

export { declaredOptions, functionSchema, type FunctionSchema };

export interface OptionCoverage {
  declared: Set<string>;
  untested: string[];
}

/** Option coverage of every verified function, by FunctionSchema.key. */
export function optionCoverage(): Map<string, OptionCoverage> {
  const verified = parseSpec().filter((r) => r.status === 'verified').map((r) => r.behavior);
  const functions = new Map(verified.flatMap((b) => {
    const f = functionSchema(b);
    return f ? [[f.key, f] as const] : [];
  }));
  const seen = new Map<string, Set<string>>([...functions.keys()].map((k) => [k, new Set<string>()]));
  for (const file of recordingFiles(`${root}recordings`)) {
    for (const e of JSON.parse(readFileSync(file, 'utf8')).trace as TraceEntry[]) {
      const f = e.call && functionSchema(e.call);
      const to = f && seen.get(f.key);
      if (to) for (const o of usedOptions(f, e)) to.add(o);
    }
  }
  // Options tested in calls the trace doesn't hold (unknown names are misdeclared()).
  for (const c of cases) for (const [fn, options] of Object.entries(c.options.coversOptions ?? {})) for (const o of options) seen.get(functionSchema(fn)?.key ?? '')?.add(o);
  const out = new Map<string, OptionCoverage>();
  for (const key of [...functions.keys()].sort()) {
    const all = declaredOptions(functions.get(key)!);
    out.set(key, { declared: all, untested: [...all].filter((o) => !seen.get(key)!.has(o)).sort() });
  }
  return out;
}

/** Cases' coversOptions that name no option of a verified function. */
export function misdeclared(coverage: Map<string, Pick<OptionCoverage, 'declared'>>, list: Array<{ name: string; options: { coversOptions?: Record<string, string[]> } }> = cases): string[] {
  return list.flatMap((c) =>
    Object.entries(c.options.coversOptions ?? {}).flatMap(([fn, options]) =>
      options.filter((o) => !coverage.get(functionSchema(fn)?.key ?? '')?.declared.has(o)).map((o) => `${c.name}: coversOptions names ${fn} ${o}, which isn't an option of a verified function`),
    ),
  );
}

export type Untested = Record<string, string[]>;

export const readUntested = (): Untested => JSON.parse(readFileSync(`${root}${UNTESTED_FILE}`, 'utf8'));

/** What's wrong with the list: untested options it lacks, and entries that aren't untested options. */
export function compareUntested(coverage: Map<string, Pick<OptionCoverage, 'untested'>>, listed: Untested): string[] {
  const problems: string[] = [];
  for (const [key, { untested }] of coverage) {
    for (const o of untested) {
      if (!listed[key]?.includes(o)) problems.push(`${key}: no recording uses ${o} in a call that succeeds. Record a case that does, or accept the gap in ${UNTESTED_FILE}`);
    }
  }
  for (const [key, options] of Object.entries(listed)) {
    for (const o of options) {
      if (!coverage.get(key)?.untested.includes(o)) problems.push(`${key}: ${UNTESTED_FILE} lists ${o}, which is tested or doesn't exist (run: npm run options -- --prune)`);
    }
  }
  return problems;
}

/**
 * Options ignored-options.ts lists that untested-options.json doesn't: a recording that uses
 * one in a successful call shows what Chrome does with it, so the replica should do that.
 */
export function unlistedIgnored(listed: Untested, ignored: Record<string, Record<string, string>> = ignoredOptions): string[] {
  return Object.entries(ignored).flatMap(([key, options]) =>
    Object.keys(options).filter((o) => !listed[key]?.includes(o)).map((o) => `${key}: src/fake/ignored-options.ts lists ${o}, which isn't in ${UNTESTED_FILE}. A recording tests it: make the replica do what it shows, and take it off the list`),
  );
}

/** The list without the entries that aren't untested options. Never adds any. */
export function pruneUntested(coverage: Map<string, Pick<OptionCoverage, 'untested'>>, listed: Untested): Untested {
  const kept = Object.entries(listed).map(([key, options]) => [key, options.filter((o) => coverage.get(key)?.untested.includes(o))] as const);
  return Object.fromEntries(kept.filter(([, options]) => options.length));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const coverage = optionCoverage();
  const args = process.argv.slice(2);
  if (args.includes('--prune')) {
    const before = readUntested();
    const after = pruneUntested(coverage, before);
    const count = (u: Untested) => Object.values(u).flat().length;
    writeFileSync(`${root}${UNTESTED_FILE}`, JSON.stringify(after, null, 2) + '\n');
    writeUntested();
    console.log(`${UNTESTED_FILE}: ${count(before) - count(after)} removed, ${count(after)} left`);
  } else if (args.length) {
    for (const [key, c] of coverage) {
      if (!args.some((a) => key.startsWith(a))) continue;
      console.log(`${key}: ${c.declared.size - c.untested.length}/${c.declared.size}`);
      for (const o of c.untested) console.log(`  ✗ ${o}`);
    }
  } else {
    const totals = new Map<string, { tested: number; all: number }>();
    for (const [key, c] of coverage) {
      for (const name of [key.split('.')[0], 'total']) {
        const t = totals.get(name) ?? { tested: 0, all: 0 };
        totals.set(name, { tested: t.tested + c.declared.size - c.untested.length, all: t.all + c.declared.size });
      }
    }
    const total = totals.get('total')!;
    totals.delete('total');
    const rows = [...totals].filter(([, t]) => t.all).sort(([, a], [, b]) => b.all - b.tested - (a.all - a.tested));
    for (const [name, t] of [...rows, ['total', total] as const]) {
      console.log(`${name.padEnd(24)} ${String(t.tested).padStart(4)}/${String(t.all).padEnd(4)} tested, ${t.all - t.tested} untested`);
    }
  }
}

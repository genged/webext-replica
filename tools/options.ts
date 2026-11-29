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
import { parseSpec } from './gen-status.js';
import { recordingFiles } from './recordings-lib.js';

const root = new URL('..', import.meta.url).pathname;
export const UNTESTED_FILE = 'untested-options.json';

type Spec = Record<string, any>;
type Schemas = Record<string, Spec>;

interface Resolved {
  ns: string;
  spec: Spec;
}

/** Follow $refs, which name a type in the same namespace ("Rule") or another ("types.ChromeSetting"). */
function resolve(all: Schemas, ns: string, spec: Spec): Resolved {
  let at: Resolved = { ns, spec };
  for (let i = 0; at.spec.$ref && i < 8; i++) {
    const ref: string = at.spec.$ref;
    const dot = ref.lastIndexOf('.');
    const [refNs, id] = dot === -1 ? [at.ns, ref] : [ref.slice(0, dot), ref.slice(dot + 1)];
    const type = all[refNs]?.types?.find((t: Spec) => t.id === id);
    if (!type) return { ns: refNs, spec: { type: 'any' } };
    at = { ns: refNs, spec: type };
  }
  return at;
}

export interface FunctionSchema {
  /** How its options are listed: a shared type's functions once ("storage.StorageArea.get"). */
  key: string;
  ns: string;
  params: Spec[];
}

/** The schema of a behavior ("tabs.query", "storage.local.get"); undefined for events and Port's methods. */
export function functionSchema(behavior: string, all: Schemas = schemas): FunctionSchema | undefined {
  const path = behavior.split('.');
  const [ns, name] = [path[0], path[path.length - 1]];
  let holder: Resolved = { ns, spec: all[ns] ?? {} };
  let owner = ns;
  for (const p of path.slice(1, -1)) {
    const prop = holder.spec.properties?.[p];
    if (!prop) return undefined;
    holder = resolve(all, holder.ns, prop);
    owner = holder.spec.id ? `${holder.ns}.${holder.spec.id}` : `${owner}.${p}`;
  }
  const f = holder.spec.functions?.find((x: Spec) => x.name === name);
  return f && { key: `${owner}.${name}`, ns: holder.ns, params: f.parameters ?? [] };
}

const enumValues = (spec: Spec): string[] => (spec.enum ?? []).map((e: string | { name: string }) => (typeof e === 'string' ? e : e.name));

/** Every option under a parameter: optional ones, properties, and each enum value. */
function declared(all: Schemas, ns: string, raw: Spec, path: string, out: Set<string>, parents: Spec[] = []) {
  const { ns: at, spec } = resolve(all, ns, raw);
  if (parents.includes(spec)) return; // a type that contains itself
  const inside = [...parents, spec];
  for (const v of enumValues(spec)) out.add(`${path}=${v}`);
  for (const c of spec.choices ?? []) declared(all, at, c, path, out, inside);
  if (spec.items) declared(all, at, spec.items, `${path}[]`, out, inside);
  for (const [k, p] of Object.entries<Spec>(spec.properties ?? {})) {
    if (p.type === 'function') continue;
    out.add(`${path}.${k}`);
    declared(all, at, p, `${path}.${k}`, out, inside);
  }
}

export function declaredOptions(f: FunctionSchema, all: Schemas = schemas): Set<string> {
  const out = new Set<string>();
  for (const p of f.params) {
    if (p.type === 'function') continue;
    if (p.optional) out.add(p.name);
    declared(all, f.ns, p, p.name, out);
  }
  return out;
}

/** Could this recorded value be what the schema describes? IDs are recorded as "$tab1". */
function fits(all: Schemas, ns: string, raw: Spec, v: Json): boolean {
  const { ns: at, spec } = resolve(all, ns, raw);
  if (spec.choices) return spec.choices.some((c: Spec) => fits(all, at, c, v));
  const placeholder = typeof v === 'string' && v.startsWith('$');
  switch (spec.type) {
    case 'integer':
    case 'number':
      return typeof v === 'number' || placeholder;
    case 'string':
    case 'boolean':
      return typeof v === spec.type;
    case 'array':
      return Array.isArray(v);
    case 'object':
      return typeof v === 'object' && v !== null && !Array.isArray(v);
    case 'function':
      return false;
    default:
      return true;
  }
}

/** Which parameter each argument is for: Chrome lets callers skip optional ones. */
function align(all: Schemas, f: FunctionSchema, args: Json[], a = 0, p = 0): Array<[Spec, Json]> | undefined {
  if (a === args.length) return f.params.slice(p).every((x) => x.optional || x.type === 'function') ? [] : undefined;
  if (p === f.params.length) return undefined;
  const param = f.params[p];
  if ((args[a] === null && param.optional) || fits(all, f.ns, param, args[a])) {
    const rest = align(all, f, args, a + 1, p + 1);
    if (rest) return [[param, args[a]], ...rest];
  }
  return param.optional ? align(all, f, args, a, p + 1) : undefined;
}

function used(all: Schemas, ns: string, raw: Spec, v: Json, path: string, out: Set<string>) {
  if (v === null) return;
  const { ns: at, spec } = resolve(all, ns, raw);
  if (typeof v === 'string' && enumValues(spec).includes(v)) out.add(`${path}=${v}`);
  for (const c of spec.choices ?? []) if (fits(all, at, c, v)) used(all, at, c, v, path, out);
  if (Array.isArray(v)) {
    if (spec.items) for (const x of v) used(all, at, spec.items, x, `${path}[]`, out);
  } else if (typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      const p = spec.properties?.[k];
      if (!p || x === null) continue;
      out.add(`${path}.${k}`);
      used(all, at, p, x, `${path}.${k}`, out);
    }
  }
}

/** The options one recorded call used. None if it failed: that doesn't show the option works. */
export function usedOptions(f: FunctionSchema, call: TraceEntry, all: Schemas = schemas): Set<string> {
  const out = new Set<string>();
  if (call.error !== undefined) return out;
  for (const [param, v] of align(all, f, call.args ?? []) ?? []) {
    if (v === null) continue;
    if (param.optional) out.add(param.name);
    used(all, f.ns, param, v, param.name, out);
  }
  return out;
}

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

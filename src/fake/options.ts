/**
 * Which options a call uses, by Chrome's schemas: shared by the replica's check of untested
 * options (Browser.checkOptions) and the coverage tool (tools/options.ts), so they can't
 * disagree about what a call used.
 *
 * Options are named by their path from the parameter: `createData.type`,
 * `options.addRules[].condition.tabIds`, with `=value` for an enum value
 * (`createData.type=popup`). An optional parameter is an option too (`reloadProperties`).
 *
 * What counts as using an option: any value that is present, `false`, defaults, `{}` and `[]`
 * included. An empty object or array uses the option, not what could be inside it. `null` and
 * `undefined` are absent, as Chrome treats them for most optional properties.
 */
import { schemas as vendored } from '../generated/schemas.js';

type Spec = Record<string, any>;
export type Schemas = Record<string, Spec>;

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

/** resolve() for the vendored schemas, remembered: the runtime check walks large calls. */
const resolved = new WeakMap<Spec, Map<string, Resolved>>();
function resolveFast(all: Schemas, ns: string, spec: Spec): Resolved {
  if (all !== vendored) return resolve(all, ns, spec);
  let byNs = resolved.get(spec);
  if (!byNs) resolved.set(spec, (byNs = new Map()));
  let r = byNs.get(ns);
  if (!r) byNs.set(ns, (r = resolve(all, ns, spec)));
  return r;
}

export interface FunctionSchema {
  /** How its options are listed: a shared type's functions once ("storage.StorageArea.get"). */
  key: string;
  ns: string;
  params: Spec[];
}

/** The schema of a behavior ("tabs.query", "storage.local.get"); undefined for events and Port's methods. */
export function functionSchema(behavior: string, all: Schemas = vendored): FunctionSchema | undefined {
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

export function declaredOptions(f: FunctionSchema, all: Schemas = vendored): Set<string> {
  const out = new Set<string>();
  for (const p of f.params) {
    if (p.type === 'function') continue;
    if (p.optional) out.add(p.name);
    declared(all, f.ns, p, p.name, out);
  }
  return out;
}

/** Could this value be what the schema describes? Recorded IDs are placeholders ("$tab1"). */
function fits(all: Schemas, ns: string, raw: Spec, v: unknown): boolean {
  const { ns: at, spec } = resolveFast(all, ns, raw);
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

/** `within`: only look inside these paths (see `paths`); everything when undefined. */
function used(all: Schemas, ns: string, raw: Spec, v: unknown, path: string, out: Set<string>, within?: ReadonlySet<string>) {
  if (v === null || v === undefined) return;
  const { ns: at, spec } = resolveFast(all, ns, raw);
  if (typeof v === 'string' && spec.enum && enumValues(spec).includes(v)) out.add(`${path}=${v}`);
  if (spec.choices) for (const c of spec.choices) if (fits(all, at, c, v)) used(all, at, c, v, path, out, within);
  if (Array.isArray(v)) {
    const items = `${path}[]`;
    if (spec.items && (!within || within.has(items))) for (const x of v) used(all, at, spec.items, x, items, out, within);
  } else if (typeof v === 'object' && spec.properties) {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      const p = spec.properties[k];
      if (!p || x === null || x === undefined) continue;
      const child = `${path}.${k}`;
      if (within && !within.has(child)) continue;
      out.add(child);
      used(all, at, p, x, child, out, within);
    }
  }
}

/**
 * The options a call used, given one value per parameter (undefined for one it skipped).
 * With `within` (from `paths`), only those options, found without looking anywhere else.
 */
export function optionsIn(f: FunctionSchema, values: readonly unknown[], all: Schemas = vendored, within?: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  f.params.forEach((param, i) => {
    const v = values[i];
    if (v === null || v === undefined || param.type === 'function' || typeof v === 'function') return;
    if (within && !within.has(param.name)) return;
    if (param.optional) out.add(param.name);
    used(all, f.ns, param, v, param.name, out, within);
  });
  return out;
}

/** Options and every path leading to them (`a`, `a.b`, `a.b[]`, `a.b[]=x`): what optionsIn needs to look inside to find them. */
export function paths(options: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const o of options) {
    for (let i = 0; i < o.length; i++) {
      if (o[i] === '.' || o[i] === '=') out.add(o.slice(0, i));
      else if (o[i] === '[') out.add(o.slice(0, i)), out.add(o.slice(0, i + 2));
    }
    out.add(o);
  }
  return out;
}

/** Which parameter each argument is for: Chrome lets callers skip optional ones. */
export function align(f: FunctionSchema, args: readonly unknown[], all: Schemas = vendored, a = 0, p = 0): unknown[] | undefined {
  if (a === args.length) return f.params.slice(p).every((x) => x.optional || x.type === 'function') ? new Array(f.params.length - p).fill(undefined) : undefined;
  if (p === f.params.length) return undefined;
  const param = f.params[p];
  if ((args[a] === null && param.optional) || fits(all, f.ns, param, args[a])) {
    const rest = align(f, args, all, a + 1, p + 1);
    if (rest) return [args[a], ...rest];
  }
  if (!param.optional) return undefined;
  const rest = align(f, args, all, a, p + 1);
  return rest && [undefined, ...rest];
}

// ------------------------------------------------------------------ opt-in names

/**
 * The name to opt in to an option with, after the function and a colon:
 * `windows.create:width`. `[]` is left out, and so is the parameter's name when a property
 * follows it, unless the rest would read as another parameter (`alarms.create:alarmInfo.name`,
 * since `name` is a parameter too).
 */
export function shortName(f: Pick<FunctionSchema, 'params'>, option: string): string {
  const flat = option.replaceAll('[]', '');
  const eq = flat.indexOf('=');
  const [path, value] = eq === -1 ? [flat, ''] : [flat.slice(0, eq), flat.slice(eq)];
  const parts = path.split('.');
  if (parts.length === 1) return flat;
  const rest = parts.slice(1);
  if (f.params.some((p) => p.name === rest[0])) return flat;
  return rest.join('.') + value;
}

/** The option and the options it is inside: `a[].b=x`, `a[].b`, `a`. */
export function optionAndParents(option: string): string[] {
  const out = [option];
  let at = option;
  const eq = at.indexOf('=');
  if (eq !== -1) out.push((at = at.slice(0, eq).replace(/\[\]$/, '')));
  for (let dot = at.lastIndexOf('.'); dot !== -1; dot = at.lastIndexOf('.')) out.push((at = at.slice(0, dot).replace(/\[\]$/, '')));
  return [...new Set(out)];
}

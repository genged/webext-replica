/**
 * Argument validation that reproduces Chrome's extension bindings layer
 * (extensions/renderer/bindings: APISignature + ArgumentSpec), driven by the
 * same JSON schemas Chromium compiles. Verified by cases/tabs/validation.
 *
 *   1. Shallow signature match: each argument is matched to a parameter by type,
 *      optional parameters may be skipped. Failure: "No matching signature."
 *   2. Deep parse of each matched argument. Failure: "Error at parameter 'x': ..."
 *
 * Both are thrown synchronously as TypeError("Error in invocation of <sig>: <msg>").
 */
import { schemas } from '../generated/schemas.js';

type Spec = Record<string, any>;

interface Param {
  name: string;
  optional: boolean;
  spec: Spec;
}

export interface Signature {
  qualified: string;
  display: string;
  params: Param[];
  /** Promise-returning API: a trailing optional callback is accepted. */
  async: boolean;
}

const sigCache = new Map<string, Signature>();

function lookupType(ns: string, ref: string): Spec | undefined {
  const [refNs, id] = ref.includes('.') ? [ref.slice(0, ref.indexOf('.')), ref.slice(ref.indexOf('.') + 1)] : [ns, ref];
  return schemas[refNs]?.types?.find((t: Spec) => t.id === id);
}

function typeName(ns: string, spec: Spec): string {
  if (spec.choices) return `[${spec.choices.map((c: Spec) => typeName(ns, c)).join('|')}]`;
  if (spec.$ref) return spec.$ref.includes('.') ? spec.$ref : `${ns}.${spec.$ref}`;
  return spec.type ?? 'any';
}

/**
 * Find the schema for `ns.fn` or for a function on a type (`storage.StorageArea.get`).
 * `display` is the name Chrome prints: `tabs.query`, or `storage.get` for area methods.
 */
export function signature(ns: string, fn: string, owner?: string, displayOwner = false): Signature {
  const key = `${ns}.${owner ?? ''}.${fn}.${displayOwner}`;
  const hit = sigCache.get(key);
  if (hit) return hit;
  const nsSchema = schemas[ns];
  const holder = owner ? nsSchema?.types?.find((t: Spec) => t.id === owner) : nsSchema;
  const f = holder?.functions?.find((x: Spec) => x.name === fn);
  if (!f) throw new Error(`webext-replica: no schema for ${ns}.${owner ? owner + '.' : ''}${fn}`);
  const params: Param[] = (f.parameters ?? []).map((p: Spec) => ({ name: p.name, optional: !!p.optional, spec: p }));
  const async = !!f.returns_async;
  const shown = params.map((p) => `${p.optional ? 'optional ' : ''}${typeName(ns, p.spec)} ${p.name}`);
  if (async) shown.push(`optional function ${f.returns_async.name ?? 'callback'}`);
  else if (params.some((p) => p.spec.type === 'function')) void 0;
  // contentSettings/basics prints the type: contentSettings.ContentSetting.set(…); storage areas don't.
  const shownName = displayOwner && owner ? `${ns}.${owner}.${fn}` : `${ns}.${fn}`;
  const sig: Signature = { qualified: `${ns}.${fn}`, display: `${shownName}(${shown.join(', ')})`, params, async };
  sigCache.set(key, sig);
  return sig;
}

/** The type name Chrome reports for a JS value ("found X"). */
export function foundType(v: unknown): string {
  if (v === undefined) return 'undefined';
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'number') return isInt32(v) ? 'integer' : 'number';
  if (typeof v === 'object') return 'object';
  return typeof v;
}

const isInt32 = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= -2147483648 && v <= 2147483647;

/**
 * Follow `$ref`s to the type itself. A type's own references are looked up in the namespace
 * that declares it: `Rect` inside extensionTypes.ImageDetails is extensionTypes.Rect, also in
 * a call to tabs.captureVisibleTab (tabs/capture-rect).
 */
function resolveIn(ns: string, spec: Spec): [Spec, string] {
  let s = spec;
  for (let i = 0; s.$ref && i < 8; i++) {
    const t = lookupType(ns, s.$ref);
    if (!t) return [{ type: 'any' }, ns];
    if (s.$ref.includes('.')) ns = s.$ref.slice(0, s.$ref.indexOf('.'));
    s = { ...t, optional: spec.optional };
  }
  return [s, ns];
}

/** ArgumentSpec::IsCorrectType: the shallow check used for signature matching. */
function shallow(outer: string, spec: Spec, v: unknown): boolean {
  const [s, ns] = resolveIn(outer, spec);
  if (s.choices) return s.choices.some((c: Spec) => shallow(ns, c, v));
  switch (s.type) {
    case 'integer':
      return isInt32(v);
    case 'number':
      return typeof v === 'number';
    case 'string':
      return typeof v === 'string';
    case 'boolean':
      return typeof v === 'boolean';
    case 'array':
      return Array.isArray(v);
    // declarativeNetRequest/get-rules-filter, runtime/array-as-object: an array is not an object
    // here, in any API, not even where any property is allowed (storage.set), nor where the
    // object is one of several types (storage.get, setIcon: runtime/array-as-object-choices).
    case 'object':
      return typeof v === 'object' && v !== null && !Array.isArray(v);
    case 'function':
      return typeof v === 'function';
    case 'binary':
      return v instanceof ArrayBuffer || ArrayBuffer.isView(v);
    default:
      return true;
  }
}

class ParseError extends Error {}

/** ArgumentSpec::ParseArgument: deep validation. Returns the value Chrome would pass on. */
function parse(outer: string, spec: Spec, v: unknown): unknown {
  const [s, ns] = resolveIn(outer, spec);
  if (s.choices) {
    const candidates = s.choices.filter((c: Spec) => shallow(ns, c, v));
    if (!candidates.length) throw new ParseError(`Invalid type: expected ${typeName(ns, s)}, found ${foundType(v)}.`);
    for (const c of candidates) {
      try {
        return parse(ns, c, v);
      } catch (e) {
        if (!(e instanceof ParseError)) throw e;
      }
    }
    throw new ParseError('Value did not match any choice.');
  }
  const t = s.type ?? 'any';
  const typeErr = () => new ParseError(`Invalid type: expected ${t}, found ${foundType(v)}.`);
  switch (t) {
    case 'integer':
    case 'number': {
      if (typeof v !== 'number') throw typeErr();
      if (t === 'integer' && !isInt32(v)) throw typeErr();
      // runtime/non-finite-numbers, history/search-end-time: a number must be finite. Measured in
      // alarms, tabs, cookies and history, so it's the shared argument check; it comes before the minimum.
      if (!Number.isFinite(v)) throw new ParseError('Value must not be NaN or Infinity.');
      if (typeof s.minimum === 'number' && v < s.minimum) throw new ParseError(`Value must be at least ${s.minimum}.`);
      if (typeof s.maximum === 'number' && v > s.maximum) throw new ParseError(`Value must be at most ${s.maximum}.`);
      return v;
    }
    case 'string': {
      // cookies/same-site, tabs/validation: a value declared as a named enum reports that name
      // ("expected cookies.SameSiteStatus, found integer"), in any API and for array items too
      // ("Error at index 0: Invalid type: expected windows.WindowType, found integer.").
      if (typeof v !== 'string') throw spec.$ref ? new ParseError(`Invalid type: expected ${typeName(outer, spec)}, found ${foundType(v)}.`) : typeErr();
      // omnibox/default-suggestion: an empty description fails the schema's minLength.
      if (typeof s.minLength === 'number' && v.length < s.minLength) throw new ParseError(`String must have at least ${s.minLength} characters; found ${v.length}.`);
      if (s.enum) {
        const values: string[] = s.enum.map((e: any) => (typeof e === 'string' ? e : e.name));
        if (!values.includes(v)) throw new ParseError(`Value must be one of ${[...values].sort().join(', ')}.`);
      }
      return v;
    }
    case 'boolean':
      if (typeof v !== 'boolean') throw typeErr();
      return v;
    case 'function':
      if (typeof v !== 'function') throw typeErr();
      return v;
    // notifications/bitmaps: an ArrayBuffer or any view of one (a typed array, a DataView);
    // an array of numbers is refused.
    case 'binary':
      if (!(v instanceof ArrayBuffer || ArrayBuffer.isView(v))) throw typeErr();
      return v;
    case 'array': {
      if (!Array.isArray(v)) throw typeErr();
      // tabGroups/basics: tabs.group({tabIds: []}) fails the array choice's minItems (the
      // message inside a choice is swallowed; the standalone wording is api_errors.cc's).
      if (typeof s.minItems === 'number' && v.length < s.minItems) throw new ParseError(`Array must have at least ${s.minItems} items; found ${v.length}.`);
      if (typeof s.maxItems === 'number' && v.length > s.maxItems) throw new ParseError(`Array must have at most ${s.maxItems} items; found ${v.length}.`);
      const item = s.items ?? { type: 'any' };
      return v.map((x, i) => {
        try {
          return parse(ns, item, x);
        } catch (e) {
          if (e instanceof ParseError) throw new ParseError(`Error at index ${i}: ${e.message}`);
          throw e;
        }
      });
    }
    case 'object': {
      if (typeof v !== 'object' || v === null || Array.isArray(v)) {
        // notifications/bitmaps: a property declared as a named type reports that name
        // ("expected notifications.NotificationBitmap, found string").
        if (spec.$ref) throw new ParseError(`Invalid type: expected ${typeName(outer, spec)}, found ${foundType(v)}.`);
        throw typeErr();
      }
      const props: Record<string, Spec> = s.properties ?? {};
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) {
        const p = props[k] ?? (s.additionalProperties as Spec | undefined);
        if (!p) {
          if (x === undefined || x === null) continue;
          throw new ParseError(`Unexpected property: '${k}'.`);
        }
        if ((x === undefined || x === null) && !(p.preserveNull || s.preserveNull)) continue;
        if (x === undefined) continue;
        try {
          out[k] = p.type === 'any' || (!p.type && !p.$ref && !p.choices) ? x : parse(ns, p, x);
        } catch (e) {
          if (e instanceof ParseError) throw new ParseError(`Error at property '${k}': ${e.message}`);
          throw e;
        }
      }
      for (const [k, p] of Object.entries(props).sort(([a], [b]) => a.localeCompare(b))) {
        if (!p.optional && !(k in out)) throw new ParseError(`Missing required property '${k}'.`);
      }
      return out;
    }
    default:
      return v;
  }
}

export interface Parsed {
  /** One entry per schema parameter (undefined when skipped). */
  args: unknown[];
  callback?: (...a: unknown[]) => void;
}

/** Validate a call the way Chrome does, or throw Chrome's TypeError. */
export function validate(sig: Signature, raw: unknown[]): Parsed {
  const params = sig.async ? [...sig.params, { name: 'callback', optional: true, spec: { type: 'function' } }] : sig.params;
  // An explicit trailing undefined is still an argument (runtime/messaging sends `undefined`);
  // signature matching lets optional parameters absorb it.
  const args = raw;
  const matched = match(sig, params, args, 0, 0);
  if (!matched) fail(sig, 'No matching signature.');
  const out: unknown[] = [];
  for (let i = 0; i < params.length; i++) {
    const v = matched[i];
    if (v === undefined || v === null) {
      out.push(undefined);
      continue;
    }
    try {
      out.push(parse(sig.qualified.split('.')[0], params[i].spec, v));
    } catch (e) {
      if (e instanceof ParseError) fail(sig, `Error at parameter '${params[i].name}': ${e.message}`);
      throw e;
    }
  }
  const callback = sig.async ? (out.pop() as Parsed['callback']) : undefined;
  return { args: out, callback };
}

function match(sig: Signature, params: Param[], args: unknown[], ai: number, pi: number): unknown[] | null {
  if (ai === args.length) {
    for (let i = pi; i < params.length; i++) if (!params[i].optional) return null;
    return new Array(params.length - pi).fill(undefined);
  }
  if (pi === params.length) return null;
  const p = params[pi];
  const a = args[ai];
  const ns = sig.qualified.split('.')[0];
  if ((a === null || a === undefined) && p.optional) {
    const rest = match(sig, params, args, ai + 1, pi + 1);
    if (rest) return [undefined, ...rest];
  } else if (shallow(ns, p.spec, a)) {
    const rest = match(sig, params, args, ai + 1, pi + 1);
    if (rest) return [a, ...rest];
  }
  if (p.optional) {
    const rest = match(sig, params, args, ai, pi + 1);
    if (rest) return [undefined, ...rest];
  }
  return null;
}

/** Refuse a call the way Chrome's bindings do: "Error in invocation of <sig>: <msg>". */
export function fail(sig: Signature, msg: string): never {
  throw new TypeError(`Error in invocation of ${sig.display}: ${msg}`);
}

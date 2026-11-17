/**
 * Converts Chromium's extension .webidl files (alarms, notifications, ... since ~M140)
 * into the same JSON schema shape as its .json schemas, so one validator handles both.
 * Covers the subset Chromium's extension IDL uses: enums, dictionaries, callbacks,
 * event interfaces, and one API interface with static functions and event attributes.
 */

type Spec = Record<string, any>;

function stripComments(s: string): string {
  return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

/** Remove leading [extended attributes], returning them and the rest. */
function takeAttrs(s: string): { attrs: string; rest: string } {
  s = s.trim();
  if (!s.startsWith('[')) return { attrs: '', rest: s };
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '[') depth++;
    else if (s[i] === ']' && --depth === 0) return { attrs: s.slice(1, i), rest: s.slice(i + 1).trim() };
  }
  return { attrs: '', rest: s };
}

/** Split on top-level commas (outside <>, ()). */
function splitTop(s: string, sep = ','): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '<' || ch === '(') depth++;
    if (ch === '>' || ch === ')') depth--;
    if (ch === sep && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

export function typeSpec(t: string, known: Set<string>): Spec {
  t = t.trim();
  if (t.endsWith('?')) return { ...typeSpec(t.slice(0, -1), known), nullable: true };
  if (t.startsWith('(') && t.endsWith(')')) return { choices: splitTop(t.slice(1, -1).replace(/\s+or\s+/g, ','), ',').map((x) => typeSpec(x, known)) };
  const gen = /^(\w+)<(.*)>$/.exec(t);
  if (gen) {
    const [, g, inner] = gen;
    if (g === 'sequence') return { type: 'array', items: typeSpec(inner, known) };
    if (g === 'record') return { type: 'object', additionalProperties: typeSpec(splitTop(inner)[1], known) };
    if (g === 'Promise') return typeSpec(inner, known);
  }
  switch (t) {
    case 'DOMString':
    case 'USVString':
      return { type: 'string' };
    case 'double':
    case 'float':
    case 'unrestricted double':
      return { type: 'number' };
    case 'long':
    case 'unsigned long':
    case 'short':
    case 'long long':
      return { type: 'integer' };
    case 'boolean':
      return { type: 'boolean' };
    case 'any':
      return { type: 'any' };
    case 'object':
      return { type: 'object', additionalProperties: { type: 'any' } };
    case 'ArrayBuffer':
      return { type: 'binary' };
    case 'undefined':
      return { type: 'undefined' };
  }
  if (known.has(t)) return { $ref: t };
  return { type: 'any' };
}

function param(p: string, known: Set<string>): Spec {
  const { rest } = takeAttrs(p);
  const optional = rest.startsWith('optional ');
  const body = optional ? rest.slice('optional '.length) : rest;
  const at = body.lastIndexOf(' ');
  return { name: body.slice(at + 1), ...typeSpec(body.slice(0, at), known), ...(optional ? { optional: true } : {}) };
}

/** Top-level definitions: [attrs] kind Name [: Base] { body }; */
function definitions(src: string): Array<{ kind: string; name: string; body: string; attrs: string; base?: string }> {
  const out: Array<{ kind: string; name: string; body: string; attrs: string; base?: string }> = [];
  let s = stripComments(src);
  // namespace-level attributes like [generate_error_messages] at file start are ignored.
  const re = /(\[[^\]]*\]\s*)?(partial\s+interface|interface|dictionary|enum|callback)\s+(\w+)(?:\s*:\s*(\w+))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const kind = m[2].replace(/\s+/g, ' ');
    const name = m[3];
    if (kind === 'callback') {
      const end = s.indexOf(';', re.lastIndex);
      out.push({ kind, name, body: s.slice(re.lastIndex, end), attrs: m[1] ?? '' });
      re.lastIndex = end + 1;
      continue;
    }
    const open = s.indexOf('{', re.lastIndex);
    let depth = 0;
    let i = open;
    for (; i < s.length; i++) {
      if (s[i] === '{') depth++;
      else if (s[i] === '}' && --depth === 0) break;
    }
    out.push({ kind, name, body: s.slice(open + 1, i), attrs: m[1] ?? '', base: m[4] });
    re.lastIndex = i + 1;
  }
  return out;
}

export function convertWebIdl(namespace: string, src: string): Spec {
  const defs = definitions(src);
  const known = new Set(defs.filter((d) => d.kind === 'dictionary' || d.kind === 'enum').map((d) => d.name));
  const types: Spec[] = [];
  const callbacks = new Map<string, Spec[]>();
  const eventListener = new Map<string, string>();
  for (const d of defs) {
    if (d.kind === 'enum') {
      types.push({ id: d.name, type: 'string', enum: splitTop(d.body).map((x) => x.replace(/"/g, '')) });
    } else if (d.kind === 'dictionary') {
      const properties: Spec = {};
      for (const member of d.body.split(';').map((x) => x.trim()).filter(Boolean)) {
        const { rest } = takeAttrs(member);
        const required = rest.startsWith('required ');
        const body = required ? rest.slice('required '.length) : rest;
        const at = body.lastIndexOf(' ');
        properties[body.slice(at + 1)] = { ...typeSpec(body.slice(0, at), known), ...(required ? {} : { optional: true }) };
      }
      types.push({ id: d.name, type: 'object', properties });
    } else if (d.kind === 'callback') {
      const m = /=\s*[\w<>?]+\s*\(([\s\S]*)\)/.exec(d.body);
      callbacks.set(d.name, m ? splitTop(m[1]).map((p) => param(p, known)) : []);
    } else if (d.kind === 'interface' && d.base === 'ExtensionEvent') {
      const m = /addListener\(\s*(\w+)/.exec(d.body);
      if (m) eventListener.set(d.name, m[1]);
    }
  }
  const functions: Spec[] = [];
  const events: Spec[] = [];
  const properties: Spec = {};
  const api = defs.find((d) => d.kind === 'interface' && !eventListener.has(d.name) && d.name !== 'Browser');
  for (const member of (api?.body ?? '').split(';').map((x) => x.trim()).filter(Boolean)) {
    const { rest } = takeAttrs(member);
    const attr = /^static\s+(readonly\s+)?attribute\s+(\w+)\s+(\w+)$/.exec(rest);
    if (attr) {
      const [, , type, name] = attr;
      if (eventListener.has(type)) events.push({ name, type: 'function', parameters: callbacks.get(eventListener.get(type)!) ?? [] });
      continue;
    }
    const fn = /^static\s+([\s\S]+?)\s+(\w+)\s*\(([\s\S]*)\)$/.exec(rest);
    if (!fn) continue;
    const [, ret, name, params] = fn;
    const f: Spec = { name, type: 'function', parameters: splitTop(params).map((p) => param(p, known)) };
    if (ret.startsWith('Promise<')) {
      const inner = ret.slice('Promise<'.length, -1);
      f.returns_async = { name: 'callback', optional: true, parameters: inner === 'undefined' ? [] : [{ name: 'result', ...typeSpec(inner, known) }] };
    } else if (ret !== 'undefined') f.returns = typeSpec(ret, known);
    functions.push(f);
  }
  return { namespace, types, functions, events, properties };
}

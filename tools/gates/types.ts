/**
 * Types gate. The fake's surface must match @types/chrome, which is what extensions compile
 * against: every function, event and constant @types/chrome declares for an in-scope
 * namespace must exist on the fake `chrome` (so code that type-checks finds it at runtime).
 * Members the fake has that @types/chrome lacks are listed as type drift (Chrome has them,
 * the types don't yet) without failing.
 * The other half of the gate is `tsc --noEmit` over the whole repo (npm run check:types).
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { Browser } from '../../src/fake/browser.js';
import { buildChrome } from '../../src/fake/chrome.js';
import { schemas } from '../../src/generated/schemas.js';
import { recordedMembers } from '../../src/generated/surface.js';

const require = createRequire(import.meta.url);
const dts = require.resolve('@types/chrome/index.d.ts');
const typesVersion = JSON.parse(readFileSync(require.resolve('@types/chrome/package.json'), 'utf8')).version;
const src = ts.createSourceFile(dts, readFileSync(dts, 'utf8'), ts.ScriptTarget.Latest, true);

const NAMESPACES = ['tabs', 'windows', 'runtime', 'storage', 'alarms', 'notifications', 'action', 'permissions'];

/** Value members (functions, consts) of `namespace chrome.<ns>`, including nested StorageArea. */
function membersOf(ns: string): Set<string> {
  const out = new Set<string>();
  const visit = (node: ts.Node, path: string[]) => {
    if (ts.isModuleDeclaration(node)) {
      const name = node.name.getText(src);
      const next = [...path, ...name.split('.')];
      if (node.body) ts.forEachChild(node.body, (c) => visit(c, next));
      return;
    }
    if (path.join('.') !== `chrome.${ns}`) return;
    if (ts.isFunctionDeclaration(node) && node.name) out.add(node.name.text);
    if (ts.isVariableStatement(node)) for (const d of node.declarationList.declarations) out.add(d.name.getText(src));
  };
  ts.forEachChild(src, (n) => visit(n, []));
  return out;
}

function inSchema(s: any, m: string): boolean {
  return [...(s.functions ?? []), ...(s.events ?? [])].some((x: any) => x.name === m) || m in (s.properties ?? {}) || (s.types ?? []).some((t: any) => t.id === m);
}

const b = new Browser({ allowUnverified: '*' });
const { chrome } = buildChrome(b);
let missing = 0;
const drift: string[] = [];
const ahead: string[] = [];
const notInWorker: string[] = [];
for (const ns of NAMESPACES) {
  const typed = membersOf(ns);
  const fake = (chrome as any)[ns];
  const nsSchema = schemas[ns];
  const recorded = recordedMembers[ns];
  for (const m of typed) {
    if (m in fake) continue;
    // Chrome itself doesn't expose it to an MV3 service worker (runtime/namespaces records the members).
    if (recorded && !recorded.includes(m)) {
      notInWorker.push(`chrome.${ns}.${m}`);
      continue;
    }
    // In a schema namespace, a member Chrome's own schema lacks is the types running ahead of this Chrome.
    if (nsSchema && !inSchema(nsSchema, m)) {
      ahead.push(`chrome.${ns}.${m}`);
      continue;
    }
    missing++;
    console.log(`  ✗ chrome.${ns}.${m}: declared by @types/chrome, missing from the fake`);
  }
  for (const m of Object.keys(fake)) {
    if (/^[A-Z][a-zA-Z]+$/.test(m) && typeof fake[m] === 'object') continue; // enum objects
    if (!typed.has(m)) drift.push(`chrome.${ns}.${m}`);
  }
}
if (notInWorker.length) console.log(`  · declared by @types/chrome but not exposed to an MV3 service worker in Chrome (runtime/namespaces): ${notInWorker.join(', ')}`);
if (ahead.length) console.log(`  · declared by @types/chrome ${typesVersion} but absent from Chrome's schema: ${ahead.join(', ')}`);
if (drift.length) console.log(`  · in Chrome's schema but not in @types/chrome ${typesVersion}: ${drift.join(', ')}`);
console.log(`types: @types/chrome ${typesVersion}${missing ? `, ${missing} member(s) missing from the fake` : ', every declared member exists'}`);
if (missing) process.exitCode = 1;

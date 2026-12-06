#!/usr/bin/env node
/**
 *   npx webext-replica report [dir...]
 *
 * Lists every chrome.* API the extension's source uses and its status in this release:
 * verified (with the Chrome version), unverified, unsupported, or unknown.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { allBehaviors, chromeVersion } from './status.js';
import { namespaceSurface } from './generated/type-data.js';

const SKIP = new Set(['node_modules', 'dist', 'build', '.git', 'coverage', '.output', '.wxt']);
const EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.vue', '.svelte']);

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name) || name.startsWith('.')) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) files(p, out);
    else if (EXT.has(extname(name)) && !/\.(test|spec)\.[cm]?[jt]sx?$/.test(name)) out.push(p);
  }
  return out;
}

function report(dirs: string[]) {
  const behaviors = allBehaviors();
  const uses = new Map<string, Set<string>>();
  const re = /\b(?:chrome|browser)\.((?:[a-zA-Z]+)(?:\.(?:local|sync|session|managed))?\.[a-zA-Z]+)\b/g;
  for (const dir of dirs) {
    for (const f of files(dir)) {
      const text = readFileSync(f, 'utf8');
      for (const m of text.matchAll(re)) {
        const name = m[1];
        if (/\.[A-Z][A-Za-z]*$/.test(name)) continue; // a type (chrome.tabs.Tab) or enum, not an API call
        (uses.get(name) ?? uses.set(name, new Set()).get(name)!).add(relative(process.cwd(), f));
      }
    }
  }
  const rows = [...uses.keys()].sort().map((name) => {
    const b = behaviors[name];
    const known = b || Object.keys(behaviors).some((k) => k.startsWith(name + '.'));
    // A member of a namespace the replica exposes but doesn't implement (SPEC.md: Namespaces not implemented).
    const ns = Object.keys(namespaceSurface).find((n) => name.startsWith((n === '_debugger' ? 'debugger' : n) + '.'));
    const status = b ? (b.status === 'verified' ? `verified (Chrome ${chromeVersion})` : b.status) : known ? '(namespace)' : ns ? 'unsupported' : 'unknown';
    const raw: string = b?.status ?? (known ? 'namespace' : ns ? 'unsupported' : 'unknown');
    return { name, status, raw, files: [...uses.get(name)!] };
  });
  const width = Math.max(10, ...rows.map((r) => r.name.length)) + 2;
  console.log(`webext-replica report — verified against Chrome ${chromeVersion}\n`);
  for (const r of rows.filter((r) => r.raw !== 'namespace')) {
    const mark = r.raw === 'verified' ? '✓' : r.raw === 'unverified' ? '~' : '✗';
    console.log(`  ${mark} ${('chrome.' + r.name).padEnd(width + 7)} ${r.status.padEnd(32)} ${r.files.slice(0, 2).join(', ')}${r.files.length > 2 ? ` +${r.files.length - 2}` : ''}`);
  }
  const count = (s: string) => rows.filter((r) => r.raw === s).length;
  console.log(`\n  ${count('verified')} verified · ${count('unverified')} unverified (fail unless allowUnverified) · ${count('unsupported') + count('unknown')} unsupported or unknown`);
  // The report reads names in the source, not the arguments calls get at run time.
  console.log("  Options aren't listed: a call that uses an untested one fails when the tests run (SPEC.md).");
  if (count('unverified')) {
    const unverified = rows.filter((r) => r.raw === 'unverified').map((r) => `'${r.name}'`);
    console.log(`\n  To allow the unverified ones: replica({ allowUnverified: [${unverified.join(', ')}] })`);
  }
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'report') report(rest.length ? rest : ['.']);
else {
  console.log('usage: webext-replica report [dir...]');
  process.exitCode = cmd ? 1 : 0;
}

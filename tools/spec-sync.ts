/**
 * Refreshes the behavior table in SPEC.md between the BEGIN/END markers.
 *
 *  - New behaviors get a row: verified if the fake implements it and a recording exercises
 *    it, unverified if implemented without evidence, unsupported otherwise.
 *  - Existing rows keep their notes; the evidence column is refreshed. A unverified row with
 *    evidence is promoted to verified, unless its notes say "(pinned)": that is how a
 *    behavior whose evidence is partial stays unverified by hand.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { evidence, inventory } from './behaviors.js';
import { parseSpec, type Row } from './gen-status.js';
import { namespaceSurface } from '../src/generated/type-data.js';
import { STAMPED_DOCS, stampChromeVersion } from './chrome-stamp.js';
import { readVersion } from './recordings-lib.js';

const root = new URL('..', import.meta.url).pathname;
const BEGIN = '<!-- BEGIN BEHAVIORS (tools/spec-sync.ts) -->';
const END = '<!-- END BEHAVIORS -->';

const spec = readFileSync(`${root}SPEC.md`, 'utf8');
if (!spec.includes(BEGIN) || !spec.includes(END)) throw new Error('SPEC.md is missing the behavior table markers');
const existing = new Map(parseSpec(spec).map((r) => [r.behavior, r]));
const ev = evidence();

const rows: Row[] = inventory().map((b) => {
  const cases = [...(ev.get(b.name) ?? [])].sort();
  const old = existing.get(b.name);
  let status: Row['status'] = old?.status ?? (!b.implemented ? 'unsupported' : cases.length ? 'verified' : 'unverified');
  const pinned = /\(pinned\)/.test(old?.notes ?? '');
  if (!b.implemented) status = 'unsupported';
  else if (status === 'unsupported') status = cases.length ? 'verified' : 'unverified';
  else if (status === 'unverified' && cases.length && !pinned) status = 'verified';
  else if (status === 'verified' && !cases.length) status = 'unverified';
  return { behavior: b.name, status, cases: status === 'unsupported' ? [] : cases, notes: old?.notes ?? '' };
});

const groups = new Map<string, Row[]>();
for (const r of rows) {
  const ns = r.behavior.split('.')[0];
  (groups.get(ns) ?? groups.set(ns, []).get(ns)!).push(r);
}
const lines: string[] = [BEGIN, ''];
for (const [ns, list] of groups) {
  const count = (s: string) => list.filter((r) => r.status === s).length;
  lines.push(`### ${ns}`, '', `${count('verified')} verified · ${count('unverified')} unverified · ${count('unsupported')} unsupported`, '');
  lines.push('| Behavior | Status | Evidence (cases) | Notes |', '| --- | --- | --- | --- |');
  for (const r of list) {
    lines.push(`| \`${r.behavior}\` | ${r.status} | ${r.cases.join(', ') || '—'} | ${r.notes} |`);
  }
  lines.push('');
}
lines.push(END);
// Namespaces that exist (so feature detection works) but have nothing implemented.
const implemented = new Set(rows.map((r) => r.behavior.split('.')[0]));
const others = Object.keys(namespaceSurface)
  .map((n) => (n === '_debugger' ? 'debugger' : n))
  .filter((n) => !implemented.has(n.split('.')[0]))
  .sort();
lines.push('', '### Namespaces not implemented', '');
lines.push(
  'These exist on `chrome` when the extension holds their permission (or manifest key), as in Chrome, so feature detection works. Calling any of their functions throws `UnsupportedError`; their events never fire.',
  '',
);
lines.push(others.map((n) => `\`${n}\``).join(', '));
const tail = spec.slice(spec.indexOf(END) + END.length).replace(/^\n+### Namespaces not implemented[\s\S]*$/, '');
const out = spec.slice(0, spec.indexOf(BEGIN)) + lines.join('\n') + '\n' + tail.replace(/^\n+/, '');
writeFileSync(`${root}SPEC.md`, out);
// The docs name the recorded Chrome version.
const { chrome } = readVersion(`${root}recordings`);
for (const file of STAMPED_DOCS) {
  const text = readFileSync(`${root}${file}`, 'utf8');
  writeFileSync(`${root}${file}`, stampChromeVersion(text, chrome));
}
const tally = (s: string) => rows.filter((r) => r.status === s).length;
console.log(`SPEC.md: ${rows.length} behaviors (${tally('verified')} verified, ${tally('unverified')} unverified, ${tally('unsupported')} unsupported)`);

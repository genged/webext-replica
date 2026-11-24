/**
 * The behavior inventory: every function and event of the in-scope namespaces, whether
 * the fake implements it, and which recordings exercise it.
 */
import { readFileSync } from 'node:fs';
import { Browser } from '../src/fake/browser.js';
import { buildChrome, FIRED_EVENTS, IMPLEMENTED_NAMESPACES, UNSUPPORTED } from '../src/fake/chrome.js';
import { schemas } from '../src/generated/schemas.js';
import { manifestV2Members, pageOnlyMembers, recordedMembers } from '../src/generated/surface.js';
import { recordingFiles } from './recordings-lib.js';
import type { TraceEntry } from '../harness/case.js';
import { cases } from '../cases/index.js';

const root = new URL('..', import.meta.url).pathname;

export interface Behavior {
  name: string;
  kind: 'function' | 'event';
  implemented: boolean;
}

export function inventory(): Behavior[] {
  const b = new Browser({ allowUnverified: '*', userScriptsEnabled: true });
  const { chrome } = buildChrome(b);
  const out: Behavior[] = [];
  const seen = new Set<string>();
  // MV2 APIs aren't behaviors to verify: the replica refuses them (ManifestV2Error).
  const add = (x: Behavior) => {
    if (manifestV2Members.includes(x.name)) return;
    if (!seen.has(x.name)) (seen.add(x.name), out.push(x));
  };
  const walk = (obj: any, path: string) => {
    for (const k of Object.keys(obj)) {
      const v = obj[k];
      const name = `${path}.${k}`;
      if (typeof v === 'function') add({ name, kind: 'function', implemented: !v[UNSUPPORTED] });
      else if (v && typeof v.addListener === 'function') add({ name, kind: 'event', implemented: FIRED_EVENTS.has(name) });
      else if (v && typeof v === 'object' && /^(local|sync|session|managed)$/.test(k)) walk(v, name);
      // contentSettings.<type> and privacy's ChromeSettings: objects with get/set (and privacy's groups).
      else if (v && typeof v === 'object' && (typeof v.get === 'function' || path === 'privacy')) walk(v, name);
    }
  };
  for (const ns of IMPLEMENTED_NAMESPACES) walk((chrome as any)[ns], ns);
  // The runtime.Port object's own members (they live on a Port, not on a namespace).
  for (const f of ['postMessage', 'disconnect']) add({ name: `runtime.Port.${f}`, kind: 'function', implemented: true });
  for (const e of ['onMessage', 'onDisconnect']) add({ name: `runtime.Port.${e}`, kind: 'event', implemented: true });
  // Schema entries the fake has no object for at all, unless Chrome on this platform doesn't
  // expose them either (runtime/namespaces*: idle.getAutoLockDelay is ChromeOS only).
  const exposed = (ns: string, m: string) => !recordedMembers[ns] || recordedMembers[ns].includes(m) || (pageOnlyMembers[ns] ?? []).includes(m);
  for (const ns of IMPLEMENTED_NAMESPACES) {
    for (const f of schemas[ns].functions ?? []) if (exposed(ns, f.name)) add({ name: `${ns}.${f.name}`, kind: 'function', implemented: false });
    for (const e of schemas[ns].events ?? []) if (exposed(ns, e.name)) add({ name: `${ns}.${e.name}`, kind: 'event', implemented: false });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** behavior name -> cases whose recording calls it or records it firing. */
export function evidence(): Map<string, Set<string>> {
  const m = new Map<string, Set<string>>();
  const visit = (e: TraceEntry, c: string) => {
    const n = e.call ?? e.event;
    if (n) (m.get(n) ?? m.set(n, new Set()).get(n)!).add(c);
    e.events?.forEach((x) => visit(x, c));
  };
  const withRecording = new Set<string>();
  for (const f of recordingFiles(`${root}recordings`)) {
    const g = JSON.parse(readFileSync(f, 'utf8'));
    withRecording.add(g.case);
    g.trace.forEach((e: TraceEntry) => visit(e, g.case));
  }
  // Behaviors a case verifies indirectly, declared with `covers` (e.g. the responder page's onMessage).
  for (const c of cases) {
    if (!withRecording.has(c.name)) continue;
    for (const n of c.options.covers ?? []) (m.get(n) ?? m.set(n, new Set()).get(n)!).add(c.name);
  }
  return m;
}

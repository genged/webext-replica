/**
 * The behavior inventory: every function and event of the in-scope namespaces, whether
 * the fake implements it, and which recordings exercise it.
 */
import { readFileSync } from 'node:fs';
import { Browser } from '../src/fake/browser.js';
import { buildChrome, FIRED_EVENTS, UNSUPPORTED } from '../src/fake/chrome.js';
import { schemas } from '../src/generated/schemas.js';
import { recordingFiles } from './recordings-lib.js';
import type { TraceEntry } from '../harness/case.js';
import { cases } from '../cases/index.js';

const root = new URL('..', import.meta.url).pathname;

export interface Behavior {
  name: string;
  kind: 'function' | 'event';
  implemented: boolean;
  /** In Chromium's vendored schema (as opposed to an IDL-defined API the fake hand-codes). */
  inSchema: boolean;
}

export function inventory(): Behavior[] {
  const b = new Browser({ allowUnverified: '*' });
  const { chrome } = buildChrome(b);
  const out: Behavior[] = [];
  const seen = new Set<string>();
  const add = (x: Behavior) => {
    if (!seen.has(x.name)) (seen.add(x.name), out.push(x));
  };
  const walk = (obj: any, path: string, inSchema: boolean) => {
    for (const k of Object.keys(obj)) {
      const v = obj[k];
      const name = `${path}.${k}`;
      if (typeof v === 'function') add({ name, kind: 'function', implemented: !v[UNSUPPORTED], inSchema });
      else if (v && typeof v.addListener === 'function') add({ name, kind: 'event', implemented: FIRED_EVENTS.has(name), inSchema });
      else if (v && typeof v === 'object' && /^(local|sync|session|managed)$/.test(k)) walk(v, name, inSchema);
    }
  };
  for (const ns of ['tabs', 'windows', 'storage', 'runtime']) walk((chrome as any)[ns], ns, true);
  for (const ns of ['alarms', 'notifications', 'action', 'permissions']) walk((chrome as any)[ns], ns, false);
  // The runtime.Port object's own members (they live on a Port, not on a namespace).
  for (const f of ['postMessage', 'disconnect']) add({ name: `runtime.Port.${f}`, kind: 'function', implemented: true, inSchema: true });
  for (const e of ['onMessage', 'onDisconnect']) add({ name: `runtime.Port.${e}`, kind: 'event', implemented: true, inSchema: true });
  // Schema entries the fake has no object for at all.
  for (const ns of ['tabs', 'windows', 'runtime']) {
    for (const f of schemas[ns].functions ?? []) add({ name: `${ns}.${f.name}`, kind: 'function', implemented: false, inSchema: true });
    for (const e of schemas[ns].events ?? []) add({ name: `${ns}.${e.name}`, kind: 'event', implemented: false, inSchema: true });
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

/**
 * Assembles the fake `chrome` object for a Browser.
 *
 * Every function and event in Chromium's schema for a supported namespace exists, so
 * feature detection behaves like Chrome. Ones the fake does not implement throw
 * UnsupportedError when called. Namespaces that need a permission are absent without it,
 * as in Chrome (`chrome.storage` is undefined without "storage").
 */
import { Browser } from './browser.js';
import { schemas } from '../generated/schemas.js';
import { TabStrip, createTabsApi, createWindowsApi } from './tabs.js';
import { StorageState, createStorageApi } from './storage.js';
import { createRuntimeApi } from './runtime.js';
import { AlarmState, createAlarmsApi } from './alarms.js';
import { UiState, createActionApi, createNotificationsApi } from './ui.js';

export interface FakeParts {
  strip: TabStrip;
  storage: StorageState;
  alarms: AlarmState;
  ui: UiState;
}

function fillFromSchema(b: Browser, ns: string, impl: Record<string, unknown>) {
  const s = schemas[ns];
  for (const f of s.functions ?? []) {
    if (f.name in impl) continue;
    impl[f.name] = b.api(ns, f.name, () => {
      throw b.unsupported(`${ns}.${f.name}`);
    });
  }
  for (const e of s.events ?? []) if (!(e.name in impl)) impl[e.name] = b.event(`${ns}.${e.name}`);
  for (const [k, p] of Object.entries<any>(s.properties ?? {})) if (!(k in impl) && 'value' in p) impl[k] = p.value;
  return impl;
}

/** Enum objects Chrome exposes (chrome.tabs.TabStatus etc.), from the schema's types. */
function enums(ns: string): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const t of schemas[ns].types ?? []) {
    if (t.type !== 'string' || !t.enum) continue;
    const o: Record<string, string> = {};
    for (const e of t.enum) {
      const v = typeof e === 'string' ? e : e.name;
      o[v.toUpperCase().replace(/[^A-Z0-9]/g, '_')] = v;
    }
    out[t.id] = o;
  }
  return out;
}

export function buildChrome(b: Browser): { chrome: typeof chrome; parts: FakeParts } {
  const strip = new TabStrip(b);
  const storage = new StorageState();
  const alarms = new AlarmState();
  const ui = new UiState();

  const c: Record<string, unknown> = {};
  c.tabs = fillFromSchema(b, 'tabs', { ...enums('tabs'), ...createTabsApi(b, strip) });
  c.windows = fillFromSchema(b, 'windows', { ...enums('windows'), ...createWindowsApi(b, strip) });
  c.runtime = fillFromSchema(b, 'runtime', { ...enums('runtime'), ...createRuntimeApi(b) });
  if (b.hasPermission('storage')) c.storage = fillFromSchema(b, 'storage', createStorageApi(b, storage));
  if (b.hasPermission('alarms')) c.alarms = createAlarmsApi(b, alarms);
  if (b.hasPermission('notifications')) c.notifications = createNotificationsApi(b, ui);
  if (!b.options.manifest || b.manifest.action) c.action = createActionApi(b, ui);

  b.chrome = c as unknown as typeof chrome;
  return { chrome: b.chrome, parts: { strip, storage, alarms, ui } };
}

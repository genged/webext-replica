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
import { idlSurface } from '../generated/idl-surface.js';
import { TabStrip, createTabsApi, createWindowsApi } from './tabs.js';
import { StorageState, createStorageApi } from './storage.js';
import { createRuntimeApi } from './runtime.js';
import { AlarmState, createAlarmsApi } from './alarms.js';
import { UiState, createActionApi, createNotificationsApi } from './ui.js';
import { PermissionPrompt, createPermissionsApi } from './permissions.js';

export interface FakeParts {
  strip: TabStrip;
  storage: StorageState;
  alarms: AlarmState;
  ui: UiState;
  prompt: PermissionPrompt;
}

/** Namespaces that exist only with a permission (or manifest key). */
const REQUIRES: Record<string, (b: Browser) => boolean> = {
  storage: (b) => b.hasPermission('storage'),
  alarms: (b) => b.hasPermission('alarms'),
  notifications: (b) => b.hasPermission('notifications'),
  action: (b) => !b.options.manifest || !!b.manifest.action,
};

/** Marks functions the fake does not implement (they throw UnsupportedError). */
export const UNSUPPORTED = Symbol.for('webext-replica.unsupported');

/** Events the fake fires. Others exist (feature detection works) but are never dispatched. */
export const FIRED_EVENTS = new Set([
  'tabs.onCreated', 'tabs.onUpdated', 'tabs.onMoved', 'tabs.onActivated', 'tabs.onHighlighted',
  'tabs.onDetached', 'tabs.onAttached', 'tabs.onRemoved',
  'windows.onCreated', 'windows.onRemoved', 'windows.onFocusChanged',
  'storage.onChanged', 'storage.local.onChanged', 'storage.sync.onChanged', 'storage.session.onChanged', 'storage.managed.onChanged',
  'runtime.onMessage', 'runtime.onMessageExternal', 'runtime.onInstalled',
  'alarms.onAlarm', 'notifications.onClicked', 'notifications.onClosed', 'notifications.onButtonClicked',
  'action.onClicked', 'permissions.onAdded', 'permissions.onRemoved',
]);

function fillFromSchema(b: Browser, ns: string, impl: Record<string, unknown>) {
  const s = schemas[ns];
  for (const f of s.functions ?? []) {
    if (f.name in impl) continue;
    const stub = b.api(ns, f.name, () => {
      throw b.unsupported(`${ns}.${f.name}`);
    });
    (stub as any)[UNSUPPORTED] = true;
    impl[f.name] = stub;
  }
  for (const e of s.events ?? []) if (!(e.name in impl)) impl[e.name] = b.event(`${ns}.${e.name}`);
  for (const [k, p] of Object.entries<any>(s.properties ?? {})) if (!(k in impl) && 'value' in p) impl[k] = p.value;
  return impl;
}

/** IDL namespaces: complete the surface from @types/chrome with unsupported stubs. */
function fillFromIdl(b: Browser, ns: string, impl: Record<string, unknown>) {
  const surface = idlSurface[ns];
  for (const f of surface?.functions ?? []) {
    if (f in impl) continue;
    const stub = b.plain(`${ns}.${f}`, () => {
      throw b.unsupported(`${ns}.${f}`);
    });
    (stub as any)[UNSUPPORTED] = true;
    impl[f] = stub;
  }
  for (const e of surface?.events ?? []) if (!(e in impl)) impl[e] = b.event(`${ns}.${e}`);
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

/** Merge objects keeping getters live (spread would read them once). */
function merge(...parts: Record<string, unknown>[]): Record<string, unknown> {
  const out = {};
  for (const p of parts) Object.defineProperties(out, Object.getOwnPropertyDescriptors(p));
  return out as Record<string, unknown>;
}

export function buildChrome(b: Browser): { chrome: typeof chrome; parts: FakeParts } {
  const strip = new TabStrip(b);
  const storage = new StorageState();
  const alarms = new AlarmState();
  const ui = new UiState();
  const prompt = new PermissionPrompt();

  const c: Record<string, unknown> = {};
  c.tabs = fillFromSchema(b, 'tabs', merge(enums('tabs'), createTabsApi(b, strip)));
  c.windows = fillFromSchema(b, 'windows', merge(enums('windows'), createWindowsApi(b, strip)));
  c.runtime = fillFromSchema(b, 'runtime', merge(enums('runtime'), createRuntimeApi(b)));
  c.storage = fillFromSchema(b, 'storage', createStorageApi(b, storage));
  c.alarms = fillFromIdl(b, 'alarms', createAlarmsApi(b, alarms));
  c.notifications = fillFromIdl(b, 'notifications', createNotificationsApi(b, ui));
  c.action = fillFromIdl(b, 'action', createActionApi(b, ui));
  c.permissions = fillFromIdl(b, 'permissions', createPermissionsApi(b, prompt));

  // Namespaces appear and disappear with permissions, as in Chrome
  // (tabs/no-tabs-permission: chrome.alarms is undefined without "alarms").
  const visible = (k: string | symbol) => typeof k !== 'string' || !REQUIRES[k] || REQUIRES[k](b);
  b.chrome = new Proxy(c, {
    get: (t, k) => (visible(k) ? Reflect.get(t, k) : undefined),
    has: (t, k) => visible(k) && Reflect.has(t, k),
    ownKeys: (t) => Reflect.ownKeys(t).filter(visible),
    getOwnPropertyDescriptor: (t, k) => (visible(k) ? Reflect.getOwnPropertyDescriptor(t, k) : undefined),
  }) as unknown as typeof chrome;
  return { chrome: b.chrome, parts: { strip, storage, alarms, ui, prompt } };
}

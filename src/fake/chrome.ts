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
import { namespaceSurface } from '../generated/type-data.js';
import { permissionGatedMembers, recordedMembers } from '../generated/surface.js';
import { TabStrip, createTabsApi, createWindowsApi } from './tabs.js';
import { StorageState, createStorageApi } from './storage.js';
import { createRuntimeApi } from './runtime.js';
import { AlarmState, createAlarmsApi } from './alarms.js';
import { UiState, createActionApi, createNotificationsApi } from './ui.js';
import { PermissionPrompt, createPermissionsApi } from './permissions.js';
import { GroupStore, createGroupApis } from './tabgroups.js';
import { createI18nApi } from './i18n.js';
import { createOffscreenApi } from './offscreen.js';
import { createWebNavigationApi } from './webnavigation.js';
import { createScriptingApi } from './scripting.js';
import { RuleState, createDnrApi, createWebRequestApi } from './network.js';
import { createDownloadsApi } from './downloads.js';
import { createUserScriptsApi } from './userscripts.js';
import { createBookmarksApi, createCookiesApi, createHistoryApi, createIdentityApi, createIdleApi, createSessionsApi } from './profile.js';
import { MenuState, createCommandsApi, createContextMenusApi, createSidePanelApi } from './menus.js';

export interface FakeParts {
  strip: TabStrip;
  storage: StorageState;
  alarms: AlarmState;
  ui: UiState;
  prompt: PermissionPrompt;
  menus: MenuState;
}

/**
 * Which chrome.* keys an extension sees (runtime/namespaces, runtime/namespaces-minimal):
 * a fixed set always; action, commands and omnibox with their manifest key; MV2-only and
 * devtools-page APIs never in a worker; every other namespace with its permission.
 */
const ALWAYS = new Set(['csi', 'dom', 'extension', 'i18n', 'loadTimes', 'management', 'permissions', 'runtime', 'tabs', 'windows']);
const MANIFEST_KEY: Record<string, string> = { action: 'action', commands: 'commands', omnibox: 'omnibox' };
const NEVER_IN_WORKER = new Set(['browserAction', 'pageAction', 'devtools']);

function namespaceVisible(b: Browser, key: string): boolean {
  if (ALWAYS.has(key)) return true;
  // runtime/namespaces: userScripts is absent until the user turns on developer mode
  // (or "Allow User Scripts") for the extension, even with the permission.
  if (key === 'userScripts' && !b.options.userScriptsEnabled) return false;
  if (NEVER_IN_WORKER.has(key)) return false;
  if (!b.options.manifest) return true; // no manifest: every permission
  if (MANIFEST_KEY[key]) return b.manifest[MANIFEST_KEY[key]] !== undefined;
  for (const p of b.granted) if (p === key || p.startsWith(key + '.')) return true;
  return false;
}

/**
 * Make each namespace show exactly the members Chrome shows a service worker
 * (runtime/namespaces, src/generated/surface.ts): drop the rest (MV2-only members such as
 * runtime.getBackgroundPage), add what's missing as unsupported stubs, and hide members
 * that need a permission the extension doesn't hold.
 */
function conformToRecorded(b: Browser, c: Record<string, unknown>) {
  for (const [ns, members] of Object.entries(recordedMembers)) {
    const obj = c[ns] as Record<string, unknown> | undefined;
    if (!obj || typeof obj !== 'object') continue;
    const keep = new Set(members);
    for (const k of Object.keys(obj)) if (!keep.has(k)) delete obj[k];
    for (const k of members) {
      if (k in obj) continue;
      if (/^on[A-Z]/.test(k)) obj[k] = b.event(`${ns}.${k}`);
      else if (/^[A-Z]/.test(k)) {
        Object.defineProperty(obj, k, {
          enumerable: true,
          get: () => {
            throw b.unsupported(`${ns}.${k}`);
          },
        });
      } else {
        const stub = b.plain(`${ns}.${k}`, () => {
          throw b.unsupported(`${ns}.${k}`);
        });
        (stub as any)[UNSUPPORTED] = true;
        obj[k] = stub;
      }
    }
    const gated = Object.entries(permissionGatedMembers).filter(([name]) => name.startsWith(ns + '.'));
    if (gated.length) {
      const hidden = (k: string | symbol) => gated.some(([name, perm]) => name === `${ns}.${String(k)}` && !b.hasPermission(perm) && !!b.options.manifest);
      c[ns] = new Proxy(obj, {
        get: (t, k) => (hidden(k) ? undefined : Reflect.get(t, k)),
        has: (t, k) => !hidden(k) && Reflect.has(t, k),
        ownKeys: (t) => Reflect.ownKeys(t).filter((k) => !hidden(k)),
        getOwnPropertyDescriptor: (t, k) => (hidden(k) ? undefined : Reflect.getOwnPropertyDescriptor(t, k)),
      });
    }
  }
}

/** A namespace the replica doesn't implement: it exists, and using any part of it fails loudly. */
function unsupportedNamespace(b: Browser, ns: string, surface: { functions: string[]; events: string[]; objects: string[] }) {
  const out: Record<string, unknown> = {};
  for (const f of surface.functions) {
    const stub = b.plain(`${ns}.${f}`, () => {
      throw b.unsupported(`${ns}.${f}`);
    });
    (stub as any)[UNSUPPORTED] = true;
    out[f] = stub;
  }
  for (const e of surface.events) out[e] = b.event(`${ns}.${e}`);
  for (const o of surface.objects) {
    out[o] = new Proxy(
      {},
      {
        get: (_t, k) => {
          if (typeof k === 'symbol' || k === 'then') return undefined;
          throw b.unsupported(`${ns}.${o}.${k}`);
        },
      },
    );
  }
  return out;
}


/** The namespaces the fake implements (the rest exist, and throw UnsupportedError). */
export const IMPLEMENTED_NAMESPACES = [
  'tabs', 'windows', 'storage', 'runtime', 'alarms', 'notifications', 'action', 'permissions',
  'tabGroups', 'webNavigation', 'i18n', 'contextMenus', 'scripting', 'commands', 'sidePanel', 'offscreen',
  'cookies', 'bookmarks', 'history', 'sessions', 'identity', 'idle', 'declarativeNetRequest', 'webRequest', 'downloads', 'userScripts',
];

/** Marks functions the fake does not implement (they throw UnsupportedError). */
export const UNSUPPORTED = Symbol.for('webext-replica.unsupported');

/** Events the fake fires. Others exist (feature detection works) but are never dispatched. */
export const FIRED_EVENTS = new Set([
  'tabs.onCreated', 'tabs.onUpdated', 'tabs.onMoved', 'tabs.onActivated', 'tabs.onHighlighted',
  'tabs.onDetached', 'tabs.onAttached', 'tabs.onRemoved', 'tabs.onReplaced', 'tabs.onZoomChange', 'windows.onBoundsChanged',
  'windows.onCreated', 'windows.onRemoved', 'windows.onFocusChanged',
  'storage.onChanged', 'storage.local.onChanged', 'storage.sync.onChanged', 'storage.session.onChanged', 'storage.managed.onChanged',
  'runtime.onMessage', 'runtime.onMessageExternal', 'runtime.onInstalled', 'runtime.onConnect',
  'runtime.Port.onMessage', 'runtime.Port.onDisconnect',
  'alarms.onAlarm', 'notifications.onClicked', 'notifications.onClosed', 'notifications.onButtonClicked',
  'action.onClicked', 'permissions.onAdded', 'permissions.onRemoved',
  'webNavigation.onBeforeNavigate', 'webNavigation.onCommitted', 'webNavigation.onDOMContentLoaded', 'webNavigation.onCompleted', 'webNavigation.onErrorOccurred',
  'contextMenus.onClicked', 'commands.onCommand',
  'cookies.onChanged', 'bookmarks.onCreated', 'bookmarks.onChanged', 'bookmarks.onMoved', 'bookmarks.onRemoved',
  'webRequest.onBeforeRequest', 'webRequest.onBeforeSendHeaders', 'webRequest.onSendHeaders', 'webRequest.onHeadersReceived',
  'webRequest.onResponseStarted', 'webRequest.onBeforeRedirect', 'webRequest.onCompleted', 'webRequest.onErrorOccurred',
  'downloads.onCreated', 'downloads.onChanged', 'downloads.onErased',
  'history.onVisited', 'history.onVisitRemoved', 'sessions.onChanged', 'idle.onStateChanged',
  'tabGroups.onCreated', 'tabGroups.onUpdated', 'tabGroups.onMoved', 'tabGroups.onRemoved',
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
  b.strip = strip;
  const storage = new StorageState();
  const alarms = new AlarmState();
  const ui = new UiState();
  const prompt = new PermissionPrompt();
  const menus = new MenuState();

  const c: Record<string, unknown> = {};
  const groups = createGroupApis(b, strip, new GroupStore());
  c.tabs = fillFromSchema(b, 'tabs', merge(enums('tabs'), createTabsApi(b, strip), groups.tabs));
  c.tabGroups = fillFromSchema(b, 'tabGroups', merge(enums('tabGroups'), groups.tabGroups));
  c.windows = fillFromSchema(b, 'windows', merge(enums('windows'), createWindowsApi(b, strip)));
  c.runtime = fillFromSchema(b, 'runtime', merge(enums('runtime'), createRuntimeApi(b)));
  c.storage = fillFromSchema(b, 'storage', createStorageApi(b, storage));
  c.alarms = fillFromSchema(b, 'alarms', createAlarmsApi(b, alarms));
  c.notifications = fillFromSchema(b, 'notifications', merge(enums('notifications'), createNotificationsApi(b, ui)));
  c.action = fillFromSchema(b, 'action', createActionApi(b, ui, strip));
  c.permissions = fillFromSchema(b, 'permissions', createPermissionsApi(b, prompt));
  c.i18n = fillFromSchema(b, 'i18n', createI18nApi(b));
  c.contextMenus = fillFromSchema(b, 'contextMenus', merge(enums('contextMenus'), createContextMenusApi(b, menus)));
  c.commands = fillFromSchema(b, 'commands', createCommandsApi(b));
  b.rules = new RuleState();
  c.declarativeNetRequest = fillFromSchema(b, 'declarativeNetRequest', merge(enums('declarativeNetRequest'), createDnrApi(b, b.rules)));
  c.webRequest = fillFromSchema(b, 'webRequest', merge(enums('webRequest'), createWebRequestApi(b)));
  c.downloads = fillFromSchema(b, 'downloads', merge(enums('downloads'), createDownloadsApi(b)));
  c.userScripts = fillFromSchema(b, 'userScripts', merge(enums('userScripts'), createUserScriptsApi(b)));
  c.cookies = fillFromSchema(b, 'cookies', merge(enums('cookies'), createCookiesApi(b)));
  c.bookmarks = fillFromSchema(b, 'bookmarks', merge(enums('bookmarks'), createBookmarksApi(b)));
  c.history = fillFromSchema(b, 'history', merge(enums('history'), createHistoryApi(b)));
  c.sessions = fillFromSchema(b, 'sessions', createSessionsApi(b, strip));
  c.identity = fillFromSchema(b, 'identity', merge(enums('identity'), createIdentityApi(b)));
  c.idle = fillFromSchema(b, 'idle', merge(enums('idle'), createIdleApi(b)));
  c.scripting = fillFromSchema(b, 'scripting', merge(enums('scripting'), createScriptingApi(b)));
  c.webNavigation = fillFromSchema(b, 'webNavigation', merge(enums('webNavigation'), createWebNavigationApi(b)));
  c.offscreen = fillFromSchema(b, 'offscreen', merge(enums('offscreen'), createOffscreenApi(b)));
  c.sidePanel = fillFromSchema(b, 'sidePanel', merge(enums('sidePanel'), createSidePanelApi(b, strip)));

  // Every other namespace @types/chrome declares exists, unimplemented (UnsupportedError).
  for (const [typedName, surface] of Object.entries(namespaceSurface)) {
    const ns = typedName === '_debugger' ? 'debugger' : typedName; // `debugger` is reserved in TypeScript
    const [top, ...rest] = ns.split('.');
    if (!rest.length) {
      if (!(top in c)) c[top] = unsupportedNamespace(b, ns, surface);
      continue;
    }
    const parent = (c[top] ??= {}) as Record<string, unknown>;
    if (!(rest[0] in parent)) parent[rest[0]] = unsupportedNamespace(b, ns, surface);
  }
  // Legacy page-timing functions Chrome still puts on chrome.* (runtime/namespaces).
  for (const f of ['csi', 'loadTimes']) {
    const stub = () => {
      throw b.unsupported(f);
    };
    (stub as any)[UNSUPPORTED] = true;
    c[f] = stub;
  }

  conformToRecorded(b, c);

  // Namespaces appear and disappear with permissions, as in Chrome
  // (tabs/no-tabs-permission: chrome.alarms is undefined without "alarms").
  const visible = (k: string | symbol) => typeof k !== 'string' || namespaceVisible(b, k);
  b.chrome = new Proxy(c, {
    get: (t, k) => (visible(k) ? Reflect.get(t, k) : undefined),
    has: (t, k) => visible(k) && Reflect.has(t, k),
    ownKeys: (t) => Reflect.ownKeys(t).filter(visible),
    getOwnPropertyDescriptor: (t, k) => (visible(k) ? Reflect.getOwnPropertyDescriptor(t, k) : undefined),
  }) as unknown as typeof chrome;
  return { chrome: b.chrome, parts: { strip, storage, alarms, ui, prompt, menus } };
}

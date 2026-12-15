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
import { manifestV2Members, manifestV2Namespaces, pageOnlyMembers, permissionGatedMembers, recordedMembers } from '../generated/surface.js';
import { ManifestV2Error } from '../errors.js';
import { isMainWorld } from './content.js';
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
import { RuleState, createDnrApi, createWebRequestApi, loadStaticRulesets } from './network.js';
import { createDownloadsApi } from './downloads.js';
import { createUserScriptsApi } from './userscripts.js';
import { createBookmarksApi, createCookiesApi, createHistoryApi, createIdentityApi, createIdleApi, createSessionsApi } from './profile.js';
import { MenuState, createCommandsApi, createContextMenusApi, createSidePanelApi } from './menus.js';
import { createManagementApi } from './management.js';
import { createTopSitesApi } from './topsites.js';
import { createBrowsingDataApi } from './browsingdata.js';
import { createOmniboxApi } from './omnibox.js';
import { createReadingListApi } from './readinglist.js';
import { createContentSettingsApi } from './contentsettings.js';
import { PRIVACY_EVENTS, createPrivacyApi } from './privacy.js';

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

/** What replaces each MV2 API in MV3 (Chrome's migration guide). */
const MV3_REPLACEMENT: Record<string, string> = {
  browserAction: 'chrome.action',
  pageAction: 'chrome.action',
  declarativeWebRequest: 'chrome.declarativeNetRequest',
  'tabs.executeScript': 'chrome.scripting.executeScript',
  'tabs.insertCSS': 'chrome.scripting.insertCSS',
  'tabs.removeCSS': 'chrome.scripting.removeCSS',
  'tabs.getSelected': 'chrome.tabs.query({ active: true, currentWindow: true })',
  'tabs.getAllInWindow': 'chrome.tabs.query({ windowId })',
  'tabs.sendRequest': 'chrome.tabs.sendMessage',
  'tabs.onSelectionChanged': 'chrome.tabs.onActivated',
  'tabs.onActiveChanged': 'chrome.tabs.onActivated',
  'tabs.onHighlightChanged': 'chrome.tabs.onHighlighted',
  'extension.sendRequest': 'chrome.runtime.sendMessage',
  'extension.onRequest': 'chrome.runtime.onMessage',
  'extension.onRequestExternal': 'chrome.runtime.onMessageExternal',
  'extension.getURL': 'chrome.runtime.getURL',
  'extension.lastError': 'chrome.runtime.lastError',
  'extension.getExtensionTabs': 'chrome.runtime.getContexts({ contextTypes: ["TAB"] })',
};

const mv2Error = (name: string) => new ManifestV2Error(`chrome.${name}`, MV3_REPLACEMENT[name]);

/** Manifest keys that only Manifest V2 has, and their MV3 replacement. */
const MV2_MANIFEST_KEYS: Record<string, string> = {
  browser_action: '"action"',
  page_action: '"action"',
  'background.scripts': '"background": { "service_worker": "…" }',
  'background.page': '"background": { "service_worker": "…" }',
  'background.persistent': '"background": { "service_worker": "…" } (service workers are never persistent)',
};

/** webext-replica runs Manifest V3 extensions only: refuse an MV2 manifest up front. */
function checkManifest(m: Record<string, any> | undefined) {
  if (!m) return;
  if (m.manifest_version !== undefined && m.manifest_version !== 3) {
    throw new ManifestV2Error(`"manifest_version": ${JSON.stringify(m.manifest_version)}`, '"manifest_version": 3');
  }
  for (const [key, replacement] of Object.entries(MV2_MANIFEST_KEYS)) {
    const [top, sub] = key.split('.');
    if (sub ? m[top] && typeof m[top] === 'object' && sub in m[top] : top in m) throw new ManifestV2Error(`The manifest key "${key}"`, replacement);
  }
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
    const keep = new Set([...members, ...(pageOnlyMembers[ns] ?? [])]);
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
    // runtime/namespaces-page: some members exist only on extension pages, not in the worker.
    const pageOnly = new Set(pageOnlyMembers[ns] ?? []);
    for (const k of pageOnly) {
      if (k in obj) continue;
      const stub = b.plain(`${ns}.${k}`, () => {
        throw b.unsupported(`${ns}.${k}`);
      });
      (stub as any)[UNSUPPORTED] = true;
      obj[k] = stub;
    }
    const mv2 = new Set(manifestV2Members.filter((n) => n.startsWith(ns + '.')).map((n) => n.slice(ns.length + 1)));
    const gated = Object.entries(permissionGatedMembers).filter(([name]) => name.startsWith(ns + '.'));
    const hidden = (k: string | symbol) =>
      // scripting/register-injects: a script in the page's own world can't reach the extension's APIs.
      isMainWorld(b.currentContext()) ||
      (typeof k === 'string' && pageOnly.has(k) && !b.currentContext().startsWith('page:')) ||
      gated.some(([name, perm]) => name === `${ns}.${String(k)}` && !b.hasPermission(perm) && !!b.options.manifest);
    c[ns] = new Proxy(obj, {
      get: (t, k) => {
        // An MV2 API is absent, as in Chrome ('in' and Object.keys don't see it), but using
        // it fails the test with what to use instead.
        if (typeof k === 'string' && mv2.has(k)) throw mv2Error(`${ns}.${k}`);
        return hidden(k) ? undefined : Reflect.get(t, k);
      },
      has: (t, k) => !hidden(k) && Reflect.has(t, k),
      ownKeys: (t) => Reflect.ownKeys(t).filter((k) => !hidden(k)),
      getOwnPropertyDescriptor: (t, k) => (hidden(k) ? undefined : Reflect.getOwnPropertyDescriptor(t, k)),
    });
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
  'cookies', 'bookmarks', 'history', 'sessions', 'identity', 'idle', 'declarativeNetRequest', 'webRequest', 'downloads', 'userScripts', 'extension',
  'management', 'topSites', 'browsingData', 'omnibox', 'readingList', 'contentSettings', 'privacy',
];

/** Marks functions the fake does not implement (they throw UnsupportedError). */
export const UNSUPPORTED = Symbol.for('webext-replica.unsupported');

/** Events the fake fires. Others exist (feature detection works) but are never dispatched. */
export const FIRED_EVENTS = new Set([
  'tabs.onCreated', 'tabs.onUpdated', 'tabs.onMoved', 'tabs.onActivated', 'tabs.onHighlighted',
  'tabs.onDetached', 'tabs.onAttached', 'tabs.onRemoved', 'tabs.onReplaced', 'tabs.onZoomChange', 'windows.onBoundsChanged',
  'windows.onCreated', 'windows.onRemoved', 'windows.onFocusChanged',
  'storage.onChanged', 'storage.local.onChanged', 'storage.sync.onChanged', 'storage.session.onChanged', 'storage.managed.onChanged',
  'runtime.onUserScriptMessage', 'runtime.onUserScriptConnect', 'runtime.onEnabled', 'runtime.onExtensionLoaded', 'runtime.onStartup', 'runtime.onUpdateAvailable',
  'runtime.onMessage', 'runtime.onMessageExternal', 'runtime.onInstalled', 'runtime.onConnect', 'runtime.onConnectExternal',
  'runtime.Port.onMessage', 'runtime.Port.onDisconnect',
  'alarms.onAlarm', 'notifications.onClicked', 'notifications.onClosed', 'notifications.onButtonClicked',
  'action.onClicked', 'permissions.onAdded', 'permissions.onRemoved',
  'webNavigation.onHistoryStateUpdated', 'webNavigation.onReferenceFragmentUpdated', 'webNavigation.onCreatedNavigationTarget',
  'webNavigation.onBeforeNavigate', 'webNavigation.onCommitted', 'webNavigation.onDOMContentLoaded', 'webNavigation.onCompleted', 'webNavigation.onErrorOccurred',
  'contextMenus.onClicked', 'commands.onCommand', 'action.onUserSettingsChanged', 'bookmarks.onChildrenReordered', 'sidePanel.onOpened', 'sidePanel.onClosed', 'notifications.onPermissionLevelChanged',
  'cookies.onChanged', 'bookmarks.onCreated', 'bookmarks.onChanged', 'bookmarks.onMoved', 'bookmarks.onRemoved',
  'webRequest.onBeforeRequest', 'webRequest.onBeforeSendHeaders', 'webRequest.onSendHeaders', 'webRequest.onHeadersReceived',
  'webRequest.onResponseStarted', 'webRequest.onBeforeRedirect', 'webRequest.onCompleted', 'webRequest.onErrorOccurred', 'webRequest.onAuthRequired',
  'declarativeNetRequest.onRuleMatchedDebug', 'downloads.onDeterminingFilename',
  'downloads.onCreated', 'downloads.onChanged', 'downloads.onErased',
  'history.onVisited', 'history.onVisitRemoved', 'sessions.onChanged', 'idle.onStateChanged',
  'tabGroups.onCreated', 'tabGroups.onUpdated', 'tabGroups.onMoved', 'tabGroups.onRemoved',
  'management.onEnabled', 'management.onDisabled',
  ...PRIVACY_EVENTS,
  'readingList.onEntryAdded', 'readingList.onEntryRemoved', 'readingList.onEntryUpdated',
  'omnibox.onInputStarted', 'omnibox.onInputChanged', 'omnibox.onInputEntered', 'omnibox.onInputCancelled', 'omnibox.onDeleteSuggestion',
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

/** chrome.extension, MV3's remains (cases/runtime/extension, runtime/page-only). */
function createExtensionApi(b: Browser) {
  const popupViews = new WeakMap<object, unknown>();
  return {
    inIncognitoContext: false,
    // runtime/extension: true for the recorder's unpacked extension (the user can turn it off).
    isAllowedFileSchemeAccess: b.api('extension', 'isAllowedFileSchemeAccess', () => b.options.fileSchemeAccess ?? true),
    isAllowedIncognitoAccess: b.api('extension', 'isAllowedIncognitoAccess', () => false),
    setUpdateUrlData: b.api('extension', 'setUpdateUrlData', () => undefined, { sync: true }),
    // runtime/get-views: the extension's pages in tabs and its open popup, narrowed by
    // fetchProperties. A popup counts for its window but for no tab; -1 is "any" for tabId and
    // windowId, and WINDOW_ID_CURRENT (-2) names no window here. (A side panel and an
    // offscreen document aren't recorded, and aren't listed.)
    // One realm here, so each page's window is globalThis; the popup's is an object of its own.
    getViews: b.api(
      'extension',
      'getViews',
      (fetch?: { type?: 'tab' | 'popup'; tabId?: number; windowId?: number }) => {
        const views: Array<{ type: 'tab' | 'popup'; tabId: number; windowId: number; view: unknown }> = [];
        for (const info of b.pageTabs.values()) {
          const tab = b.tabs.get(info.tabId);
          if (tab) views.push({ type: 'tab', tabId: tab.id, windowId: tab.windowId, view: globalThis });
        }
        const popup = b.popup;
        if (popup && b.windows.has(popup.windowId)) {
          if (!popupViews.has(popup)) popupViews.set(popup, { location: { href: popup.url } });
          views.push({ type: 'popup', tabId: -1, windowId: popup.windowId, view: popupViews.get(popup) });
        }
        const wanted = (asked: number | undefined, has: number) => asked === undefined || asked === -1 || asked === has;
        return views.filter((v) => (fetch?.type === undefined || fetch.type === v.type) && wanted(fetch?.tabId, v.tabId) && wanted(fetch?.windowId, v.windowId)).map((v) => v.view);
      },
      { sync: true },
    ),
    getBackgroundPage: b.api('extension', 'getBackgroundPage', () => null, { sync: true }),
  };
}

/** Merge objects keeping getters live (spread would read them once). */
function merge(...parts: Record<string, unknown>[]): Record<string, unknown> {
  const out = {};
  for (const p of parts) Object.defineProperties(out, Object.getOwnPropertyDescriptors(p));
  return out as Record<string, unknown>;
}

export function buildChrome(b: Browser): { chrome: typeof chrome; parts: FakeParts } {
  checkManifest(b.options.manifest as Record<string, any> | undefined);
  const strip = new TabStrip(b);
  b.strip = strip;
  const storage = new StorageState();
  const alarms = new AlarmState();
  const ui = new UiState();
  const prompt = new PermissionPrompt();
  const menus = new MenuState();
  b.lifecycle = { storage, alarms, strip };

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
  c.extension = fillFromSchema(b, 'extension', merge(enums('extension'), createExtensionApi(b)));
  b.rules = new RuleState();
  loadStaticRulesets(b, b.rules);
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
  c.management = fillFromSchema(b, 'management', merge(enums('management'), createManagementApi(b)));
  c.topSites = fillFromSchema(b, 'topSites', createTopSitesApi(b));
  c.browsingData = fillFromSchema(b, 'browsingData', createBrowsingDataApi(b));
  c.omnibox = fillFromSchema(b, 'omnibox', merge(enums('omnibox'), createOmniboxApi(b)));
  c.readingList = fillFromSchema(b, 'readingList', createReadingListApi(b));
  c.contentSettings = fillFromSchema(b, 'contentSettings', merge(enums('contentSettings'), createContentSettingsApi(b)));
  c.privacy = fillFromSchema(b, 'privacy', merge(enums('privacy'), createPrivacyApi(b)));

  // Every other namespace @types/chrome declares exists, unimplemented (UnsupportedError).
  for (const [typedName, surface] of Object.entries(namespaceSurface)) {
    const ns = typedName === '_debugger' ? 'debugger' : typedName; // `debugger` is reserved in TypeScript
    const [top, ...rest] = ns.split('.');
    if (manifestV2Namespaces.includes(top)) continue;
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
    get: (t, k) => {
      if (typeof k === 'string' && manifestV2Namespaces.includes(k)) throw mv2Error(k);
      return visible(k) ? Reflect.get(t, k) : undefined;
    },
    has: (t, k) => visible(k) && Reflect.has(t, k),
    ownKeys: (t) => Reflect.ownKeys(t).filter(visible),
    getOwnPropertyDescriptor: (t, k) => (visible(k) ? Reflect.getOwnPropertyDescriptor(t, k) : undefined),
  }) as unknown as typeof chrome;
  return { chrome: b.chrome, parts: { strip, storage, alarms, ui, prompt, menus } };
}

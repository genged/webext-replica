/** chrome.permissions and the user's answer to a permission prompt. Verified by cases/permissions/basics. */
import { isOrigin, isValidPattern, matchPattern, type Browser, type TabState } from './browser.js';
import { knownPermissions } from '../generated/type-data.js';
import { permissionWarnings } from './permission-warnings.js';

export class PermissionPrompt {
  /** How the simulated user answers chrome.permissions.request. */
  answer: boolean | ((req: chrome.permissions.Permissions) => boolean) = false;
  requests: chrome.permissions.Permissions[] = [];
}

export function grant(b: Browser, perms: chrome.permissions.Permissions) {
  const added: chrome.permissions.Permissions = { permissions: [], origins: [] };
  for (const p of perms.permissions ?? []) if (!b.granted.has(p)) (b.granted.add(p), added.permissions!.push(p));
  for (const o of perms.origins ?? []) if (!b.grantedOrigins.has(o)) (b.grantedOrigins.add(o), added.origins!.push(o));
  if (added.permissions!.length || added.origins!.length) b.event('permissions.onAdded').dispatch(added);
}

export function revoke(b: Browser, perms: chrome.permissions.Permissions) {
  const removed: chrome.permissions.Permissions = { permissions: [], origins: [] };
  for (const p of perms.permissions ?? []) if (b.granted.delete(p)) removed.permissions!.push(p);
  for (const o of perms.origins ?? []) if (b.grantedOrigins.delete(o)) removed.origins!.push(o);
  if (removed.permissions!.length || removed.origins!.length) b.event('permissions.onRemoved').dispatch(removed);
}

/**
 * The user allows one site on chrome://extensions ("Site access: on click", then the site),
 * as recorded in permissions/user-grant. Only a site the manifest's required host
 * permissions reach can be allowed there (permissions/host-access-requests: one under
 * <all_urls>); an optional one isn't granted (permissions/request-gesture).
 */
export function allowSite(b: Browser, origin: string) {
  if (!((b.manifest.host_permissions as string[] | undefined) ?? []).some((h) => patternsOverlap(h, origin))) return;
  grant(b, { origins: [origin] });
}

/** Split a list like ['tabs', 'https://*.example.com/*'] into the Permissions shape. */
export function toPermissions(list: string[] | chrome.permissions.Permissions): chrome.permissions.Permissions {
  if (!Array.isArray(list)) return list;
  return { permissions: list.filter((p) => !isOrigin(p)) as chrome.permissions.Permissions['permissions'], origins: list.filter(isOrigin) };
}

const known = new Set(knownPermissions);

/**
 * permissions.getAll() lists permissions in Chromium's internal ID order, not alphabetically:
 * long-standing ones alphabetically, newer ones after them (permissions/basics). This is the
 * order measured for the permissions the recorder holds; others sort alphabetically after.
 */
const ID_ORDER = [
  'alarms', 'bookmarks', 'browsingData', 'contentSettings', 'contextMenus', 'cookies', 'downloads', 'downloads.open', 'downloads.shelf',
  'history', 'identity', 'idle', 'management', 'nativeMessaging', 'notifications', 'privacy', 'sessions', 'storage', 'tabs', 'topSites',
  'webNavigation', 'webRequest', 'declarativeNetRequest', 'declarativeNetRequestFeedback', 'tabGroups', 'scripting', 'offscreen',
  'sidePanel', 'downloads.ui', 'webRequestAuthProvider', 'readingList', 'userScripts',
];
const byChromeOrder = (a: string, b: string) => {
  const ia = ID_ORDER.indexOf(a);
  const ib = ID_ORDER.indexOf(b);
  if (ia >= 0 && ib >= 0) return ia - ib;
  if (ia >= 0) return -1;
  if (ib >= 0) return 1;
  return a.localeCompare(b);
};

/** A match pattern with any path: what it says about sites. */
const siteOf = (pattern: string) => (pattern === '<all_urls>' ? pattern : pattern.replace(/^([^:]+:\/\/[^/]*)\/.*$/, '$1/*'));

/** Whether two match patterns can match the same site (paths aside). */
function patternsOverlap(x: string, y: string): boolean {
  if (x === '<all_urls>' || y === '<all_urls>') return true;
  const parse = (p: string) => /^([^:]+):\/\/([^/]*)\//.exec(p);
  const [mx, my] = [parse(x), parse(y)];
  if (!mx || !my) return false;
  const web = (scheme: string) => ['http', 'https', 'ws', 'wss'].includes(scheme);
  const schemes = mx[1] === my[1] || (mx[1] === '*' && web(my[1])) || (my[1] === '*' && web(mx[1]));
  const within = (host: string, base: string) => host === base || host.endsWith('.' + base);
  const hosts = (h: string, k: string): boolean => {
    if (h === '*' || k === '*') return true;
    if (h.startsWith('*.') && k.startsWith('*.')) return within(h.slice(2), k.slice(2)) || within(k.slice(2), h.slice(2));
    if (h.startsWith('*.')) return within(k, h.slice(2));
    if (k.startsWith('*.')) return within(h, k.slice(2));
    return h === k;
  };
  return schemes && hosts(mx[2], my[2]);
}

export function createPermissionsApi(b: Browser, prompt: PermissionPrompt) {
  const api = b.api.bind(b);
  const check = (req: chrome.permissions.Permissions) => {
    for (const p of req.permissions ?? []) if (!known.has(p)) throw new Error(`'${p}' is not a recognized permission.`);
    for (const o of req.origins ?? []) {
      if (!isValidPattern(o)) throw new Error(`Invalid value for origin pattern ${o}: ${o.includes('://') ? 'Invalid host wildcard.' : 'Missing scheme separator.'}`);
    }
  };
  const declared = (req: chrome.permissions.Permissions) => {
    if (!b.options.manifest) return;
    const perms = new Set([...(b.manifest.permissions ?? []), ...(b.manifest.optional_permissions ?? [])]);
    const origins = [...(b.manifest.host_permissions ?? []), ...(b.manifest.optional_host_permissions ?? [])];
    for (const p of req.permissions ?? []) if (!perms.has(p)) throw new Error('Only permissions specified in the manifest may be requested.');
    for (const o of req.origins ?? []) if (!origins.some((d) => d === '<all_urls>' || d === o)) throw new Error('Only permissions specified in the manifest may be requested.');
  };
  const allOrigins = () => {
    const out = new Set(b.grantedOrigins);
    for (const cs of (b.manifest.content_scripts as Array<{ matches?: string[] }> | undefined) ?? []) for (const m of cs.matches ?? []) out.add(m);
    return out;
  };
  interface HostAccessRequest {
    tabId?: number;
    documentId?: string;
    pattern?: string;
  }
  /** The tab a host access request names, by exactly one of tabId and documentId (host-access-requests). */
  const requestTab = (req: HostAccessRequest): TabState => {
    if ((req.tabId === undefined) === (req.documentId === undefined)) throw new Error("Must specify either 'documentId' or 'tabId'.");
    if (req.tabId !== undefined) return b.strip.tab(req.tabId);
    const tab = [...b.tabs.values()].find((t) => t.documentId === req.documentId);
    if (!tab) throw new Error(`No document with ID '${req.documentId}'.`);
    return tab;
  };
  const originOf = (url: string) => {
    try {
      return new URL(url).origin;
    } catch {
      return url;
    }
  };
  /**
   * A tab's request state. host-access-requests: it ends (the request, and the rate limit's
   * memory) when the tab goes to another site, or when the extension gets access to the
   * site while a request is open; a new page on the same site keeps it.
   */
  const requestState = (tab: TabState, create: boolean) => {
    let state = b.hostAccessRequests.get(tab.id);
    if (state && (state.origin !== originOf(tab.url) || (state.request && b.hasHostAccess(tab.url)))) {
      b.hostAccessRequests.delete(tab.id);
      state = undefined;
    }
    if (!state && create) b.hostAccessRequests.set(tab.id, (state = { origin: originOf(tab.url) }));
    return state;
  };
  /** host-access-requests: an extension changes its request in a tab at most once a second. */
  const throttled = (state: { changed?: number }) => state.changed !== undefined && b.now - state.changed < 1000;
  return {
    // permissions/basics: names sorted; origins include content_scripts match patterns.
    getAll: api('permissions', 'getAll', () => ({ origins: [...allOrigins()].sort(), permissions: [...b.granted].sort(byChromeOrder) })),
    contains: api('permissions', 'contains', (req: chrome.permissions.Permissions) => {
      check(req);
      const origins = allOrigins();
      return (req.permissions ?? []).every((p) => b.granted.has(p)) && (req.origins ?? []).every((o) => origins.has(o) || origins.has('<all_urls>'));
    }),
    request: api('permissions', 'request', (req: chrome.permissions.Permissions) => {
      check(req);
      // permissions/basics: outside a user gesture (e.g. from the service worker), Chrome refuses.
      if (!b.contexts.inGesture()) throw new Error('This function must be called during a user gesture');
      declared(req);
      const missing = { permissions: (req.permissions ?? []).filter((p) => !b.granted.has(p)), origins: (req.origins ?? []).filter((o) => !b.grantedOrigins.has(o)) };
      if (!missing.permissions.length && !missing.origins.length) return true;
      // permissions/request-gesture: what adds no install warning (alarms) is granted without a prompt.
      const before = permissionWarnings(b.granted, b.grantedOrigins);
      if (permissionWarnings([...b.granted, ...missing.permissions], [...b.grantedOrigins, ...missing.origins]).every((w) => before.includes(w))) {
        grant(b, missing);
        return true;
      }
      prompt.requests.push(structuredClone(req));
      const yes = typeof prompt.answer === 'function' ? prompt.answer(req) : prompt.answer;
      if (yes) grant(b, req);
      return yes;
    }),
    remove: api('permissions', 'remove', (req: chrome.permissions.Permissions) => {
      check(req);
      const required = new Set(b.manifest.permissions ?? []);
      const requiredHosts = new Set((b.manifest.host_permissions as string[] | undefined) ?? []);
      // permissions/user-grant: a host the manifest requires can't be removed either.
      if ((req.permissions ?? []).some((p) => required.has(p)) || (req.origins ?? []).some((o) => requiredHosts.has(o))) {
        throw new Error('You cannot remove required permissions.');
      }
      declared(req);
      revoke(b, req);
      return true;
    }),
    // permissions/host-access, host-access-requests, host-access-minimal
    addHostAccessRequest: api('permissions', 'addHostAccessRequest', (req: HostAccessRequest) => {
      const tab = requestTab(req);
      if (req.pattern !== undefined && !isValidPattern(req.pattern)) throw new Error("Extension cannot add a request with an invalid value for 'pattern'.");
      const required = (b.manifest.host_permissions as string[] | undefined) ?? [];
      const optional = (b.manifest.optional_host_permissions as string[] | undefined) ?? [];
      if (!required.length && !optional.length) {
        // Not recorded (both recorder extensions ask for hosts): the error is Chromium's
        // kExtensionHasNoHostPermissionsError.
        b.gateOption('permissions.addHostAccessRequest:noHostPermissions', 'A request from an extension whose manifest has no host permissions is not recorded.');
        throw new Error('Extension cannot add a host access request when it does not have any host permissions.');
      }
      if (b.hasHostAccess(tab.url)) throw new Error('Extension cannot add a host access request for a host it already has access to.');
      if (req.pattern !== undefined && ![...required, ...optional].some((h) => patternsOverlap(h, req.pattern!))) {
        throw new Error('Extension cannot add a host access request with a pattern that does match any of its host permissions.');
      }
      // host-access-minimal: on a site the manifest doesn't ask for, the call resolves but
      // there is no request (removing it says it doesn't exist).
      if (![...required, ...optional].some((h) => matchPattern(h, tab.url))) return undefined;
      const state = requestState(tab, true)!;
      // host-access-requests: a pattern that doesn't match the tab's site is accepted too, and
      // takes away the request that was there.
      if (req.pattern !== undefined && !matchPattern(siteOf(req.pattern), tab.url)) {
        delete state.request;
        return undefined;
      }
      if (throttled(state)) throw new Error('Extension cannot add a host access request due to rate limiting.');
      state.changed = b.now;
      // Adding again replaces the request, and its pattern.
      state.request = req.pattern === undefined ? {} : { pattern: req.pattern };
      return undefined;
    }),
    removeHostAccessRequest: api('permissions', 'removeHostAccessRequest', (req: HostAccessRequest) => {
      const tab = requestTab(req);
      if (req.pattern !== undefined && !isValidPattern(req.pattern)) throw new Error("Extension cannot remove a request with an invalid value for 'pattern'.");
      const state = requestState(tab, false);
      // host-access-requests: without a pattern any request is removed; with one, only a
      // request made with exactly that pattern. A missing request is reported before the rate limit.
      if (!state?.request || (req.pattern !== undefined && state.request.pattern !== req.pattern)) {
        throw new Error("Extension cannot remove a host access request that doesn't exist.");
      }
      if (throttled(state)) throw new Error('Extension cannot remove a host access request due to rate limiting.');
      state.changed = b.now;
      delete state.request;
      return undefined;
    }),
    onAdded: b.event('permissions.onAdded'),
    onRemoved: b.event('permissions.onRemoved'),
  };
}

/**
 * The user sets the extension's "Site access" on chrome://extensions (permissions/user-grant):
 * "On click" withholds the manifest's host permissions (onRemoved); "On all sites" grants
 * back the ones still withheld (onAdded; none if the user already allowed them one by one).
 */
export function setSiteAccess(b: Browser, access: 'ON_CLICK' | 'ON_ALL_SITES') {
  const hosts = (b.manifest.host_permissions as string[] | undefined) ?? [];
  if (access === 'ON_CLICK') revoke(b, { origins: hosts.filter((o) => b.grantedOrigins.has(o)) });
  else grant(b, { origins: hosts.filter((o) => !b.grantedOrigins.has(o)) });
}

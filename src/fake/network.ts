/**
 * The network as extensions see it: chrome.declarativeNetRequest rules (which can block or
 * redirect page loads) and chrome.webRequest events for each page load. The fake's only
 * requests are top-level page loads (type main_frame). Measured by
 * cases/declarativeNetRequest/rules and cases/webRequest/events.
 */
import type { Browser, TabState } from './browser.js';
import { matchPattern } from './browser.js';

// ------------------------------------------------------------------ declarativeNetRequest

interface Rule {
  id: number;
  priority?: number;
  action: { type: string; redirect?: { url?: string; extensionPath?: string } };
  condition: {
    urlFilter?: string;
    regexFilter?: string;
    isUrlFilterCaseSensitive?: boolean;
    resourceTypes?: string[];
    excludedResourceTypes?: string[];
    requestDomains?: string[];
    excludedRequestDomains?: string[];
    requestMethods?: string[];
  };
}

/** Tie-break among equal priorities: allow-type actions win (Chromium's RulesetMatcher). */
const ACTION_RANK: Record<string, number> = { allow: 5, allowAllRequests: 4, block: 3, upgradeScheme: 2, redirect: 1, modifyHeaders: 0 };

/** DNR urlFilter syntax: `||` domain anchor, `|` start/end anchors, `*` wildcard, `^` separator. */
function urlFilterRegex(filter: string, caseSensitive: boolean): RegExp {
  let f = filter;
  let prefix = '';
  let suffix = '';
  if (f.startsWith('||')) {
    prefix = '^[a-z][a-z0-9+.-]*://([^/?#]*\\.)?';
    f = f.slice(2);
  } else if (f.startsWith('|')) {
    prefix = '^';
    f = f.slice(1);
  }
  if (f.endsWith('|')) {
    suffix = '$';
    f = f.slice(0, -1);
  }
  const body = [...f]
    .map((ch) => (ch === '*' ? '.*' : ch === '^' ? '(?:[^a-zA-Z0-9_.%-]|$)' : ch.replace(/[.+?${}()|[\]\\/]/g, '\\$&')))
    .join('');
  return new RegExp(prefix + body + suffix, caseSensitive ? '' : 'i');
}

const domainMatches = (host: string, domains: string[]) => domains.some((d) => host === d || host.endsWith('.' + d));

function ruleMatches(r: Rule, url: string, type: string, method = 'get'): boolean {
  const c = r.condition;
  // declarativeNetRequest/rules: without resourceTypes, a rule matches every type but main_frame.
  if (c.resourceTypes ? !c.resourceTypes.includes(type) : type === 'main_frame') return false;
  if (c.excludedResourceTypes?.includes(type)) return false;
  if (c.requestMethods && !c.requestMethods.includes(method)) return false;
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    return false;
  }
  if (c.requestDomains && !domainMatches(host, c.requestDomains)) return false;
  if (c.excludedRequestDomains && domainMatches(host, c.excludedRequestDomains)) return false;
  if (c.regexFilter !== undefined) return new RegExp(c.regexFilter, c.isUrlFilterCaseSensitive ? '' : 'i').test(url);
  if (c.urlFilter !== undefined) return urlFilterRegex(c.urlFilter, !!c.isUrlFilterCaseSensitive).test(url);
  return true;
}

export class RuleState {
  dynamic: Rule[] = [];
  session: Rule[] = [];

  /** The winning rule for a request, with its ruleset ID. */
  match(url: string, type: string): { rule: Rule; rulesetId: string } | undefined {
    const all = [
      ...this.dynamic.map((rule) => ({ rule, rulesetId: '_dynamic' })),
      ...this.session.map((rule) => ({ rule, rulesetId: '_session' })),
    ].filter((x) => ruleMatches(x.rule, url, type));
    all.sort((a, b) => (b.rule.priority ?? 1) - (a.rule.priority ?? 1) || (ACTION_RANK[b.rule.action.type] ?? 0) - (ACTION_RANK[a.rule.action.type] ?? 0));
    return all[0];
  }
}

/** Rule checks, in Chromium's order, with its messages (declarativeNetRequest/rules). */
function validateRule(r: Rule, taken: Set<number>) {
  if (r.id < 1) throw new Error(`Rule with id ${r.id} has an invalid value for id key. This should be greater than or equal to 1.`);
  if (taken.has(r.id)) throw new Error(`Rule with id ${r.id} does not have a unique ID.`);
  if (r.priority !== undefined && r.priority < 1) throw new Error(`Rule with id ${r.id} has an invalid value for priority key. This should be greater than or equal to 1.`);
  if (r.condition.urlFilter !== undefined && r.condition.regexFilter !== undefined) {
    throw new Error(`Rule with id ${r.id} can only specify one of "urlFilter" or "regexFilter" keys.`);
  }
  if (r.action.type === 'redirect' && !r.action.redirect) throw new Error(`Rule with id ${r.id} specifies an incorrect value for the "action.redirect" key.`);
  if (r.condition.regexFilter !== undefined) {
    try {
      new RegExp(r.condition.regexFilter);
    } catch {
      throw new Error(`Rule with id ${r.id} specified an invalid regular expression.`);
    }
  }
}

export function createDnrApi(b: Browser, s: RuleState) {
  const update = (which: 'dynamic' | 'session') => (o: { addRules?: Rule[]; removeRuleIds?: number[] }) => {
    const remove = new Set(o.removeRuleIds ?? []);
    const kept = s[which].filter((r) => !remove.has(r.id));
    const taken = new Set(kept.map((r) => r.id));
    for (const r of o.addRules ?? []) {
      validateRule(r, taken);
      taken.add(r.id);
    }
    s[which] = [...kept, ...structuredClone(o.addRules ?? [])];
    return undefined;
  };
  const get = (which: 'dynamic' | 'session') => (f: { ruleIds?: number[] } = {}) =>
    structuredClone(s[which].filter((r) => !f?.ruleIds || f.ruleIds.includes(r.id)));
  return {
    updateDynamicRules: b.api('declarativeNetRequest', 'updateDynamicRules', update('dynamic')),
    updateSessionRules: b.api('declarativeNetRequest', 'updateSessionRules', update('session')),
    getDynamicRules: b.api('declarativeNetRequest', 'getDynamicRules', get('dynamic')),
    getSessionRules: b.api('declarativeNetRequest', 'getSessionRules', get('session')),
    testMatchOutcome: b.api('declarativeNetRequest', 'testMatchOutcome', (r: { url: string; type: string }) => {
      const m = s.match(r.url, r.type);
      return { matchedRules: m ? [{ ruleId: m.rule.id, rulesetId: m.rulesetId }] : [] };
    }),
    isRegexSupported: b.api('declarativeNetRequest', 'isRegexSupported', (r: { regex: string }) => {
      try {
        new RegExp(r.regex);
        return { isSupported: true };
      } catch {
        return { isSupported: false, reason: 'syntaxError' };
      }
    }),
    getAvailableStaticRuleCount: b.api('declarativeNetRequest', 'getAvailableStaticRuleCount', () => 330000),
    getEnabledRulesets: b.api('declarativeNetRequest', 'getEnabledRulesets', () => []),
    MAX_NUMBER_OF_DYNAMIC_RULES: 30000,
    MAX_NUMBER_OF_SESSION_RULES: 5000,
    MAX_NUMBER_OF_REGEX_RULES: 1000,
    GUARANTEED_MINIMUM_STATIC_RULES: 30000,
  };
}

// ------------------------------------------------------------------ webRequest

const WR_EVENTS = ['onBeforeRequest', 'onBeforeSendHeaders', 'onSendHeaders', 'onHeadersReceived', 'onAuthRequired', 'onResponseStarted', 'onBeforeRedirect', 'onCompleted', 'onErrorOccurred'];

interface RequestFilter {
  urls: string[];
  types?: string[];
  tabId?: number;
  windowId?: number;
}

export function createWebRequestApi(b: Browser) {
  const out: Record<string, unknown> = {
    MAX_HANDLER_BEHAVIOR_CHANGED_CALLS_PER_10_MINUTES: 20,
    handlerBehaviorChanged: b.api('webRequest', 'handlerBehaviorChanged', () => undefined),
  };
  for (const name of WR_EVENTS) {
    const ev = b.event(`webRequest.${name}`);
    const wrappers = new Map<Function, (d: Record<string, unknown>) => unknown>();
    out[name] = {
      addListener(cb: (d: unknown) => unknown, filter: RequestFilter, _extraInfoSpec?: string[]) {
        if (typeof cb !== 'function' || !filter || !Array.isArray(filter.urls)) {
          throw new TypeError(`Error in invocation of webRequest.${name}.addListener(function callback, webRequest.RequestFilter filter, optional array extraInfoSpec): No matching signature.`);
        }
        const w = (d: Record<string, unknown>) => {
          if (!filter.urls.some((p) => matchPattern(p, d.url as string))) return;
          if (filter.types && !filter.types.includes(d.type as string)) return;
          if (filter.tabId !== undefined && filter.tabId !== d.tabId) return;
          if (filter.windowId !== undefined && b.tabs.get(d.tabId as number)?.windowId !== filter.windowId) return;
          return cb(d);
        };
        wrappers.set(cb, w);
        ev.addListener(w);
      },
      removeListener(cb: Function) {
        const w = wrappers.get(cb);
        if (w) ev.removeListener(w);
        wrappers.delete(cb);
      },
      hasListener: (cb: Function) => wrappers.has(cb),
      hasListeners: () => wrappers.size > 0,
    };
  }
  return out;
}

let nextRequest = 1;

/**
 * One page load as a request (webRequest/events): onBeforeRequest, onBeforeSendHeaders and
 * onSendHeaders, then onHeadersReceived, onResponseStarted and onCompleted, or
 * onErrorOccurred. A navigation an extension started (tabs.update) carries its origin as
 * the initiator. Returns the URL the load ends at and its error, if any.
 */
export function pageRequest(b: Browser, t: TabState, url: string, initiator: string | undefined, requestId = nextRequest++): { url: string; error?: string } {
  const base = () => ({
    documentLifecycle: 'active',
    frameId: 0,
    frameType: 'outermost_frame',
    ...(initiator ? { initiator } : {}),
    method: 'GET',
    parentFrameId: -1,
    requestId: String(requestId),
    tabId: t.id,
    timeStamp: b.now,
    type: 'main_frame',
    url,
  });
  const fire = (name: string, extra: Record<string, unknown> = {}) => b.event(`webRequest.${name}`).dispatch({ ...base(), ...extra });
  const rules = b.rules;
  const m = rules?.match(url, 'main_frame');
  if (m && m.rule.action.type === 'block') {
    fire('onBeforeRequest');
    fire('onErrorOccurred', { error: 'net::ERR_BLOCKED_BY_CLIENT', fromCache: false });
    return { url, error: 'net::ERR_BLOCKED_BY_CLIENT' };
  }
  if (m && m.rule.action.type === 'redirect') {
    const r = m.rule.action.redirect!;
    const target = r.url ?? (r.extensionPath ? `chrome-extension://${b.extensionId}${r.extensionPath}` : url);
    fire('onBeforeRequest');
    fire('onBeforeRedirect', { fromCache: false, redirectUrl: target, statusCode: 307, statusLine: 'HTTP/1.1 307 Internal Redirect' });
    // declarativeNetRequest/rules: the same request (same requestId) continues to the target;
    // the tab goes straight there (onUpdated reports only the target).
    return pageRequest(b, t, target, initiator, requestId);
  }
  fire('onBeforeRequest');
  fire('onBeforeSendHeaders');
  fire('onSendHeaders');
  const failure = failingHostError(b, url);
  if (failure) {
    fire('onErrorOccurred', { error: failure, fromCache: false });
    return { url, error: failure };
  }
  const status = { statusCode: 200, statusLine: 'HTTP/1.1 200 OK' };
  fire('onHeadersReceived', status);
  fire('onResponseStarted', { fromCache: false, ip: '127.0.0.1', ...status });
  fire('onCompleted', { fromCache: false, ip: '127.0.0.1', ...status });
  return { url };
}

/** The network error for a URL on a failing host (BrowserOptions.failingHosts), if any. */
export function failingHostError(b: Browser, url: string): string | undefined {
  try {
    return b.options.failingHosts?.[new URL(url).hostname];
  } catch {
    return undefined;
  }
}

/**
 * declarativeNetRequest/rules: after an http(s) page loads, Chrome requests /favicon.ico
 * for it: a subresource request (type image) from the page, which carries its documentId.
 */
export function faviconRequest(b: Browser, t: TabState) {
  let origin: string;
  try {
    const u = new URL(t.url);
    if (!/^https?:$/.test(u.protocol)) return;
    origin = u.origin;
  } catch {
    return;
  }
  const url = `${origin}/favicon.ico`;
  if (b.rules?.match(url, 'image')?.rule.action.type === 'block') return;
  const base = {
    documentId: t.documentId,
    documentLifecycle: 'active',
    frameId: 0,
    frameType: 'outermost_frame',
    initiator: origin,
    method: 'GET',
    parentFrameId: -1,
    requestId: String(nextRequest++),
    tabId: t.id,
    type: 'image',
    url,
  };
  const fire = (name: string, extra: Record<string, unknown> = {}) => b.event(`webRequest.${name}`).dispatch({ ...base, timeStamp: b.now, ...extra });
  const status = { statusCode: 200, statusLine: 'HTTP/1.1 200 OK' };
  fire('onBeforeRequest');
  fire('onBeforeSendHeaders');
  fire('onSendHeaders');
  fire('onHeadersReceived', status);
  fire('onResponseStarted', { fromCache: false, ip: '127.0.0.1', ...status });
  fire('onCompleted', { fromCache: false, ip: '127.0.0.1', ...status });
}

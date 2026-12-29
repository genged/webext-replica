/**
 * The network as extensions see it: chrome.declarativeNetRequest rules (which can block or
 * redirect page loads) and chrome.webRequest events for each page load. The fake's only
 * requests are top-level page loads (type main_frame) and their favicons. The rules
 * themselves are in dnr.ts. Measured by cases/declarativeNetRequest/* and cases/webRequest/events.
 */
import type { Browser, TabState } from './browser.js';
import { matchPattern } from './browser.js';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkLimits, compileRegex, LIMITS, matchRules, redirectTarget, testRequest, validateRule, type Match, type Rule, type RuleRequest } from './dnr.js';

// ------------------------------------------------------------------ declarativeNetRequest

/**
 * Regexes need an opt-in: the replica can accept one that Chrome refuses (its 2KB limit on
 * a compiled regex isn't modeled; SPEC.md, "Known limits"). Checked where the replica would
 * accept or use one, so what Chrome is recorded refusing needs no opt-in
 * (declarativeNetRequest/regex). Static rules are checked when a request gets to their regex.
 */
function requireRegex(b: Browser) {
  b.gateOption(
    'declarativeNetRequest.regexFilter',
    'Chrome may refuse this regex: it limits a compiled regex to 2KB, which the replica doesn\'t model (SPEC.md, "Known limits of the evidence"). Check your regexes in Chrome.',
  );
}

interface StaticRuleset {
  id: string;
  rules: Rule[];
  enabled: boolean;
  disabled: Set<number>;
}

export interface MatchedRule {
  rule: { ruleId: number; rulesetId: string };
  tabId: number;
  timeStamp: number;
}

export class RuleState {
  dynamic: Rule[] = [];
  session: Rule[] = [];
  /** The manifest's declarative_net_request.rule_resources (declarativeNetRequest/static). */
  static: StaticRuleset[] = [];
  /** Rules that matched requests (getMatchedRules). */
  matched: MatchedRule[] = [];
  /** setExtensionActionOptions: show the per-tab match count as the badge. */
  countAsBadge = false;
  actionCount = new Map<number, number>();

  /** The rules that apply to a request, the highest first. */
  match(q: RuleRequest, b: Browser): Match[] {
    const on = this.static.filter((r) => r.enabled).map((r) => ({ id: r.id, rules: r.rules.filter((rule) => !r.disabled.has(rule.id)) }));
    return matchRules([...on, { id: '_dynamic', rules: this.dynamic }, { id: '_session', rules: this.session }], q, b.extensionId, () => requireRegex(b));
  }
}

/** Load the manifest's static rulesets from the extension's files. */
export function loadStaticRulesets(b: Browser, s: RuleState) {
  const resources = ((b.manifest.declarative_net_request as { rule_resources?: Array<{ id: string; enabled: boolean; path: string }> } | undefined)?.rule_resources) ?? [];
  s.static = resources.map((r) => {
    const file = b.options.extensionRoot ? join(b.options.extensionRoot, r.path) : '';
    const rules = file && existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Rule[]) : ((b.options.staticRules?.[r.id] ?? []) as Rule[]);
    return { id: r.id, rules, enabled: r.enabled, disabled: new Set<number>() };
  });
}

/** Static rules count against a shared quota (declarativeNetRequest/static: 330000 minus enabled rules). */
const STATIC_RULE_QUOTA = 330000;

export function createDnrApi(b: Browser, s: RuleState) {
  const ruleset = (id: string) => {
    const r = s.static.find((x) => x.id === id);
    if (!r) throw new Error(`Invalid ruleset id: ${id}.`);
    return r;
  };
  const update = (which: 'dynamic' | 'session') => (o: { addRules?: Rule[]; removeRuleIds?: number[] }) => {
    const remove = new Set(o.removeRuleIds ?? []);
    const kept = s[which].filter((r) => !remove.has(r.id));
    const taken = new Set(kept.map((r) => r.id));
    for (const r of o.addRules ?? []) {
      validateRule(r, taken, which === 'session');
      taken.add(r.id);
    }
    const next = [...kept, ...structuredClone(o.addRules ?? [])];
    checkLimits(which, next, s[which === 'dynamic' ? 'session' : 'dynamic']);
    if (o.addRules?.some((r) => r.condition.regexFilter !== undefined)) requireRegex(b);
    s[which] = next;
    return undefined;
  };
  // declarativeNetRequest/get-rules-filter: rules come in the order they were added, whatever the
  // order of ruleIds; an empty list finds nothing, and IDs no rule has are ignored.
  const get = (which: 'dynamic' | 'session') => (f: { ruleIds?: number[] } = {}) =>
    structuredClone(s[which].filter((r) => !f?.ruleIds || f.ruleIds.includes(r.id)));
  return {
    updateDynamicRules: b.api('declarativeNetRequest', 'updateDynamicRules', update('dynamic')),
    updateSessionRules: b.api('declarativeNetRequest', 'updateSessionRules', update('session')),
    getDynamicRules: b.api('declarativeNetRequest', 'getDynamicRules', get('dynamic')),
    getSessionRules: b.api('declarativeNetRequest', 'getSessionRules', get('session')),
    testMatchOutcome: b.api('declarativeNetRequest', 'testMatchOutcome', (r: Parameters<typeof testRequest>[0]) => ({
      matchedRules: s.match(testRequest(r), b).map((m) => ({ ruleId: m.rule.id, rulesetId: m.rulesetId })),
    })),
    isRegexSupported: b.api('declarativeNetRequest', 'isRegexSupported', (r: { regex: string; isCaseSensitive?: boolean }) => {
      if (!compileRegex(r.regex, !!r.isCaseSensitive)) return { isSupported: false, reason: 'syntaxError' };
      requireRegex(b);
      return { isSupported: true };
    }),
    getAvailableStaticRuleCount: b.api('declarativeNetRequest', 'getAvailableStaticRuleCount', () =>
      STATIC_RULE_QUOTA - s.static.filter((r) => r.enabled).reduce((n, r) => n + r.rules.length, 0),
    ),
    getEnabledRulesets: b.api('declarativeNetRequest', 'getEnabledRulesets', () => s.static.filter((r) => r.enabled).map((r) => r.id)),
    updateEnabledRulesets: b.api('declarativeNetRequest', 'updateEnabledRulesets', (o: { enableRulesetIds?: string[]; disableRulesetIds?: string[] }) => {
      const off = (o.disableRulesetIds ?? []).map(ruleset);
      const on = (o.enableRulesetIds ?? []).map(ruleset);
      for (const r of off) r.enabled = false;
      for (const r of on) r.enabled = true;
      return undefined;
    }),
    updateStaticRules: b.api('declarativeNetRequest', 'updateStaticRules', (o: { rulesetId: string; disableRuleIds?: number[]; enableRuleIds?: number[] }) => {
      const r = ruleset(o.rulesetId);
      for (const id of o.disableRuleIds ?? []) r.disabled.add(id);
      for (const id of o.enableRuleIds ?? []) r.disabled.delete(id);
      return undefined;
    }),
    getDisabledRuleIds: b.api('declarativeNetRequest', 'getDisabledRuleIds', (o: { rulesetId: string }) => [...ruleset(o.rulesetId).disabled].sort((x, y) => x - y)),
    getMatchedRules: b.api('declarativeNetRequest', 'getMatchedRules', (f: { tabId?: number; minTimeStamp?: number } = {}) => ({
      rulesMatchedInfo: s.matched.filter((m) => (f?.tabId === undefined || m.tabId === f.tabId) && (f?.minTimeStamp === undefined || m.timeStamp >= f.minTimeStamp)).map((m) => structuredClone(m)),
    })),
    // declarativeNetRequest/feedback: the badge shows the tab's match count; tabUpdate adds to it.
    setExtensionActionOptions: b.api('declarativeNetRequest', 'setExtensionActionOptions', (o: { displayActionCountAsBadgeText?: boolean; tabUpdate?: { tabId: number; increment: number } }) => {
      if (o.displayActionCountAsBadgeText !== undefined) s.countAsBadge = o.displayActionCountAsBadgeText;
      if (o.tabUpdate) {
        if (!b.tabs.has(o.tabUpdate.tabId)) throw new Error(`No tab with id: ${o.tabUpdate.tabId}.`);
        s.actionCount.set(o.tabUpdate.tabId, (s.actionCount.get(o.tabUpdate.tabId) ?? 0) + o.tabUpdate.increment);
      }
      return undefined;
    }),
    onRuleMatchedDebug: b.event('declarativeNetRequest.onRuleMatchedDebug'),
    ...LIMITS,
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
    const wrappers = new Map<Function, (d: Record<string, unknown>, respond?: (r: unknown) => void) => unknown>();
    out[name] = {
      addListener(cb: (d: unknown, callback?: (r: unknown) => void) => unknown, filter: RequestFilter, extraInfoSpec: string[] = []) {
        if (typeof cb !== 'function' || !filter || !Array.isArray(filter.urls)) {
          throw new TypeError(`Error in invocation of webRequest.${name}.addListener(function callback, webRequest.RequestFilter filter, optional array extraInfoSpec): No matching signature.`);
        }
        const w = (d: Record<string, unknown>, respond?: (r: unknown) => void) => {
          if (!filter.urls.some((p) => matchPattern(p, d.url as string))) return;
          if (filter.types && !filter.types.includes(d.type as string)) return;
          if (filter.tabId !== undefined && filter.tabId !== d.tabId) return;
          if (filter.windowId !== undefined && b.tabs.get(d.tabId as number)?.windowId !== filter.windowId) return;
          // webRequest/auth: an asyncBlocking listener answers through its callback, a
          // blocking one with its return value.
          if (respond && extraInfoSpec.includes('asyncBlocking')) return cb(d, respond);
          const r = cb(d);
          if (respond && extraInfoSpec.includes('blocking') && r) respond(r);
          return r;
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
export function pageRequest(b: Browser, t: TabState, url: string, initiator: string | undefined, requestId = nextRequest++, visited: string[] = []): { url: string; error?: string } {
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
  // The replica's pages have no response headers for rules to read (SPEC.md, "Known limits").
  const matches = rules?.match({ url, type: 'main_frame', initiator, tabId: t.id }, b) ?? [];
  const m = matches[0];
  const target = m?.rule.action.type === 'redirect' ? redirectTarget(m.rule, url, b.extensionId) : undefined;
  if (target !== undefined && (visited.includes(target) || visited.length >= 20)) {
    // declarativeNetRequest/redirects: a redirect back to where the request has been stops it.
    // (The cap, for chains that never repeat a URL, is not measured.)
    const error = visited.includes(target) ? 'net::ERR_ABORTED' : 'net::ERR_TOO_MANY_REDIRECTS';
    fire('onErrorOccurred', { error, fromCache: false });
    return { url, error };
  }
  // A new page load (not a redirect's continuation) starts a new match count for the tab.
  if (rules && requestId === nextRequest - 1) rules.actionCount.delete(t.id);
  for (const x of rules ? matches : []) {
    // declarativeNetRequest/feedback: a match is logged, counted, and reported to unpacked extensions.
    const rule = { ruleId: x.rule.id, rulesetId: x.rulesetId };
    rules!.matched.push({ rule, tabId: t.id, timeStamp: b.now });
    rules!.actionCount.set(t.id, (rules!.actionCount.get(t.id) ?? 0) + 1);
    const { timeStamp: _t, ...request } = base();
    b.event('declarativeNetRequest.onRuleMatchedDebug').dispatch({ request, rule });
  }
  if (m?.rule.action.type === 'block') {
    fire('onBeforeRequest');
    fire('onErrorOccurred', { error: 'net::ERR_BLOCKED_BY_CLIENT', fromCache: false });
    return { url, error: 'net::ERR_BLOCKED_BY_CLIENT' };
  }
  if (target !== undefined) {
    fire('onBeforeRequest');
    fire('onBeforeRedirect', { fromCache: false, redirectUrl: target, statusCode: 307, statusLine: 'HTTP/1.1 307 Internal Redirect' });
    // declarativeNetRequest/rules: the same request (same requestId) continues to the target;
    // the tab goes straight there (onUpdated reports only the target).
    return pageRequest(b, t, target, initiator, requestId, [...visited, url]);
  }
  fire('onBeforeRequest');
  fire('onBeforeSendHeaders');
  fire('onSendHeaders');
  const failure = failingHostError(b, url);
  if (failure) {
    // webRequest/events: since Chrome 159 a request that reached the server and failed
    // (net::ERR_EMPTY_RESPONSE) reports its ip; blocked and aborted ones still don't
    // (declarativeNetRequest/redirects).
    fire('onErrorOccurred', { error: failure, fromCache: false, ip: '127.0.0.1' });
    return { url, error: failure };
  }
  const host = (() => {
    try {
      return new URL(url);
    } catch {
      return undefined;
    }
  })();
  const auth = host && b.options.authHosts?.[host.hostname];
  if (auth) {
    // webRequest/auth: a 401 asks extensions for credentials (onAuthRequired); with them the
    // request is sent again and completes.
    const challenge = { statusCode: 401, statusLine: 'HTTP/1.1 401 Unauthorized' };
    fire('onHeadersReceived', challenge);
    let answer: { authCredentials?: { username: string; password: string }; cancel?: boolean } | undefined;
    const respond = (r: unknown) => {
      answer ??= r as typeof answer;
    };
    b.event('webRequest.onAuthRequired').dispatch(
      { ...base(), challenger: { host: host!.hostname, port: Number(host!.port) || (host!.protocol === 'https:' ? 443 : 80) }, isProxy: false, realm: auth.realm, scheme: auth.scheme ?? 'basic', ...challenge },
      respond,
    );
    const ok = answer?.authCredentials && (auth.username === undefined || (answer.authCredentials.username === auth.username && answer.authCredentials.password === auth.password));
    if (answer?.cancel || !ok) {
      // Without credentials Chrome asks the user; the replica's user cancels: the 401 page loads.
      fire('onResponseStarted', { fromCache: false, ip: '127.0.0.1', ...challenge });
      fire('onCompleted', { fromCache: false, ip: '127.0.0.1', ...challenge });
      return { url };
    }
    fire('onBeforeSendHeaders');
    fire('onSendHeaders');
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
  if (b.rules?.match({ url, type: 'image', initiator: origin, topUrl: t.url, tabId: t.id }, b)[0]?.rule.action.type === 'block') return;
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

/**
 * declarativeNetRequest's rules: which are valid, which match a request, which of those win,
 * and where a redirect goes. Measured by cases/declarativeNetRequest/{conditions, priority,
 * validation, limits, regex, redirects}. What isn't modeled is in SPEC.md, "Known limits".
 */
import { siteOf } from './sites.js';

export interface HeaderInfo {
  header: string;
  values?: string[];
  excludedValues?: string[];
}

interface ModifyHeader {
  header: string;
  operation: string;
  value?: string;
}

interface UrlTransform {
  scheme?: string;
  host?: string;
  port?: string;
  path?: string;
  query?: string;
  queryTransform?: { removeParams?: string[]; addOrReplaceParams?: Array<{ key: string; value: string; replaceOnly?: boolean }> };
  fragment?: string;
  username?: string;
  password?: string;
}

export interface Rule {
  id: number;
  priority?: number;
  action: {
    type: string;
    redirect?: { url?: string; extensionPath?: string; transform?: UrlTransform; regexSubstitution?: string };
    requestHeaders?: ModifyHeader[];
    responseHeaders?: ModifyHeader[];
  };
  condition: {
    urlFilter?: string;
    regexFilter?: string;
    isUrlFilterCaseSensitive?: boolean;
    initiatorDomains?: string[];
    excludedInitiatorDomains?: string[];
    requestDomains?: string[];
    excludedRequestDomains?: string[];
    topDomains?: string[];
    excludedTopDomains?: string[];
    domains?: string[];
    excludedDomains?: string[];
    resourceTypes?: string[];
    excludedResourceTypes?: string[];
    requestMethods?: string[];
    excludedRequestMethods?: string[];
    domainType?: string;
    tabIds?: number[];
    excludedTabIds?: number[];
    responseHeaders?: HeaderInfo[];
    excludedResponseHeaders?: HeaderInfo[];
  };
}

/** A request, as rules see it. */
export interface RuleRequest {
  url: string;
  type: string;
  method?: string;
  initiator?: string;
  topUrl?: string;
  tabId?: number;
  /** The response's headers, by lowercase name. Absent: only the rules that run before the request. */
  responseHeaders?: Map<string, string[]>;
}

const hostOf = (url: string | undefined): string | undefined => {
  try {
    return url === undefined ? undefined : new URL(url).hostname;
  } catch {
    return undefined;
  }
};

// ------------------------------------------------------------------ regexFilter (RE2)

const re2Only = (what: string) =>
  new Error(`webext-replica can't evaluate this declarativeNetRequest regex: ${what} means something else in JavaScript than in Chrome's RE2. See SPEC.md, "Known limits of the evidence".`);

/**
 * The JavaScript regex for an RE2 pattern, or undefined when RE2 refuses its syntax
 * (declarativeNetRequest/regex: lookaround, backreferences, \c, \u, \k, [^], repeats over
 * 1000). Syntax that only RE2 has, or reads differently, throws: never match it wrongly.
 */
export function compileRegex(source: string, caseSensitive: boolean): RegExp | undefined {
  let inClass = false;
  for (let i = 0; i < source.length; i++) {
    const rest = source.slice(i);
    if (source[i] === '\\') {
      const c = source[++i];
      if (c === undefined) return undefined;
      if (/[cuk]/.test(c) || (!inClass && /[1-9]/.test(c))) return undefined;
      if (/[0-9]/.test(c) || (/[a-zA-Z]/.test(c) && !/[dDsSwWfnrtvxbB]/.test(c)) || (inClass && /[bB]/.test(c)) || (c === 'x' && !/^\\x[0-9a-fA-F]{2}/.test(rest))) throw re2Only(`\\${c}`);
    } else if (inClass) {
      if (source[i] === ']') inClass = false;
      else if (rest.startsWith('[:')) throw re2Only('[:class:]');
    } else if (source[i] === '[') {
      inClass = true;
      if (source[i + 1] === '^') i++;
      // RE2 reads a leading ] as a literal, so "[^]" never ends.
      if (source[i + 1] === ']') {
        if (!source.includes(']', i + 2)) return undefined;
        throw re2Only('a leading ] in a character class');
      }
    } else if (/^\(\?(=|!|<=|<!)/.test(rest)) {
      return undefined;
    } else if (rest.startsWith('(?') && !/^\(\?(:|<[A-Za-z_]\w*>)/.test(rest)) {
      throw re2Only(rest.slice(0, 3));
    } else {
      const repeat = /^\{(\d+)(?:,(\d*))?\}/.exec(rest);
      if (repeat && (Number(repeat[1]) > 1000 || Number(repeat[2] ?? 0) > 1000)) return undefined;
    }
  }
  try {
    return new RegExp(source, caseSensitive ? '' : 'i');
  } catch {
    return undefined;
  }
}

// ------------------------------------------------------------------ conditions

/** urlFilter syntax: `||` domain anchor, `|` start/end anchors, `*` wildcard, `^` separator. */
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

/**
 * declarativeNetRequest/conditions: the most specific listed domain decides, so
 * initiatorDomains [sub.a.test] with excludedInitiatorDomains [a.test] matches sub.a.test;
 * a domain in both lists is excluded. A request without the domain only passes exclusions.
 */
function domainsAllow(host: string | undefined, included: string[] | undefined, excluded: string[] | undefined): boolean {
  if (host === undefined) return !included;
  const best = (list: string[] = []) =>
    Math.max(-1, ...list.map((d) => d.toLowerCase()).filter((d) => host === d || host.endsWith('.' + d)).map((d) => d.length));
  const out = best(excluded);
  return included ? best(included) > out : out === -1;
}

/** declarativeNetRequest/conditions: `*` is any text and `?` at most one character; case doesn't matter. */
const valueMatches = (pattern: string, value: string) =>
  new RegExp('^' + [...pattern].map((ch) => (ch === '*' ? '.*' : ch === '?' ? '.?' : ch.replace(/[.+^${}()|[\]\\/]/g, '\\$&'))).join('') + '$', 'i').test(value);

/** declarativeNetRequest/conditions: one excluded value is enough to rule the header out; an empty `values` is none. */
function headerMatches(info: HeaderInfo, headers: Map<string, string[]>): boolean {
  const values = headers.get(info.header.toLowerCase());
  if (!values) return false;
  if (info.excludedValues?.some((p) => values.some((v) => valueMatches(p, v)))) return false;
  return !info.values?.length || info.values.some((p) => values.some((v) => valueMatches(p, v)));
}

const readsResponse = (r: Rule) => !!(r.condition.responseHeaders || r.condition.excludedResponseHeaders);

function ruleMatches(r: Rule, q: RuleRequest, beforeRegex: () => void): boolean {
  const c = r.condition;
  const host = hostOf(q.url);
  if (host === undefined) return false;
  // Without type conditions a rule matches every type but main_frame; an excludedResourceTypes
  // that isn't empty is enough to include main_frame.
  if (c.resourceTypes ? !c.resourceTypes.includes(q.type) : q.type === 'main_frame' && !c.excludedResourceTypes?.length) return false;
  if (c.excludedResourceTypes?.includes(q.type)) return false;
  // Only HTTP requests have a method, whatever the caller passes: wss:// fails requestMethods
  // and passes excludedRequestMethods.
  if (/^https?:/i.test(q.url)) {
    const method = q.method ?? 'get';
    if (c.excludedRequestMethods?.includes(method)) return false;
    if (c.requestMethods && !c.requestMethods.includes(method)) return false;
  } else if (c.requestMethods) return false;
  // No tab is tab -1.
  const tabId = q.tabId ?? -1;
  if (c.tabIds && !c.tabIds.includes(tabId)) return false;
  if (c.excludedTabIds?.includes(tabId)) return false;
  const initiator = hostOf(q.initiator);
  if (!domainsAllow(initiator, c.initiatorDomains ?? c.domains, c.excludedInitiatorDomains ?? c.excludedDomains)) return false;
  if (!domainsAllow(host, c.requestDomains, c.excludedRequestDomains)) return false;
  // Without a top URL, the initiator stands in for it.
  if (!domainsAllow(hostOf(q.topUrl) ?? initiator, c.topDomains, c.excludedTopDomains)) return false;
  // Parties are compared by site, whatever the scheme. No initiator is a third party.
  if (c.domainType) {
    const first = initiator !== undefined && siteOf(initiator) === siteOf(host);
    if (first !== (c.domainType === 'firstParty')) return false;
  }
  if (readsResponse(r)) {
    const headers = q.responseHeaders;
    if (!headers) return false;
    if (c.responseHeaders && !c.responseHeaders.some((h) => headerMatches(h, headers))) return false;
    if (c.excludedResponseHeaders?.some((h) => headerMatches(h, headers))) return false;
  }
  if (c.regexFilter !== undefined) {
    // Last, so a rule the other conditions rule out never needs its regex.
    beforeRegex();
    return !!compileRegex(c.regexFilter, !!c.isUrlFilterCaseSensitive)?.test(q.url);
  }
  if (c.urlFilter !== undefined) return urlFilterRegex(c.urlFilter, !!c.isUrlFilterCaseSensitive).test(q.url);
  return true;
}

// ------------------------------------------------------------------ redirects

/** declarativeNetRequest/redirects: each pair replaces the next parameter with its key; pairs left over are appended. */
function transformQuery(search: string, t: NonNullable<UrlTransform['queryTransform']>): string {
  const escape = (s: string) => encodeURIComponent(s).replace(/%20/g, '+');
  const remove = new Set((t.removeParams ?? []).map(escape));
  const pending = (t.addOrReplaceParams ?? []).map((p) => ({ key: escape(p.key), text: `${escape(p.key)}=${escape(p.value)}`, replaceOnly: !!p.replaceOnly }));
  const out: string[] = [];
  for (const part of search.replace(/^\?/, '').split('&').filter(Boolean)) {
    const key = part.split('=')[0];
    if (remove.has(key)) continue;
    const at = pending.findIndex((p) => p.key === key);
    out.push(at === -1 ? part : pending.splice(at, 1)[0].text);
  }
  out.push(...pending.filter((p) => !p.replaceOnly).map((p) => p.text));
  return out.length ? `?${out.join('&')}` : '';
}

/**
 * Where a redirect or upgradeScheme rule sends a request; undefined when it changes nothing
 * or gives an invalid URL (declarativeNetRequest/redirects, priority): the request goes on.
 */
export function redirectTarget(r: Rule, url: string, extensionId: string): string | undefined {
  let target: string | undefined;
  try {
    const { redirect } = r.action;
    if (r.action.type === 'upgradeScheme') {
      target = url.startsWith('http:') ? url.replace(/^http:/, 'https:') : undefined;
    } else if (redirect?.url !== undefined) {
      target = new URL(redirect.url).href;
    } else if (redirect?.extensionPath !== undefined) {
      target = `chrome-extension://${extensionId}${redirect.extensionPath}`;
    } else if (redirect?.transform) {
      const t = redirect.transform;
      const u = new URL(t.scheme ? url.replace(/^[^:]+/, t.scheme) : url);
      if (t.host !== undefined) u.hostname = t.host;
      if (t.port !== undefined) u.port = t.port;
      if (t.path !== undefined) u.pathname = t.path;
      if (t.query !== undefined) u.search = t.query;
      if (t.queryTransform) u.search = transformQuery(u.search, t.queryTransform);
      if (t.fragment !== undefined) u.hash = t.fragment;
      if (t.username !== undefined) u.username = t.username;
      if (t.password !== undefined) u.password = t.password;
      target = u.href;
    } else if (redirect?.regexSubstitution !== undefined) {
      // Only the part that matched is replaced; \0 is all of it.
      const re = compileRegex(r.condition.regexFilter!, !!r.condition.isUrlFilterCaseSensitive)!;
      target = new URL(url.replace(re, (...m) => redirect.regexSubstitution!.replace(/\\(\\|\d)/g, (_, d) => (d === '\\' ? '\\' : (m[Number(d)] ?? ''))))).href;
    }
  } catch {
    return undefined;
  }
  return target === url ? undefined : target;
}

// ------------------------------------------------------------------ which rules win

export interface Match {
  rule: Rule;
  rulesetId: string;
}

/** Among equal priorities (declarativeNetRequest/priority, every pair of actions). */
const ACTION_RANK: Record<string, number> = { allow: 5, allowAllRequests: 4, block: 3, upgradeScheme: 2, redirect: 1 };
const isAllow = (m: Match) => m.rule.action.type === 'allow' || m.rule.action.type === 'allowAllRequests';
const priority = (m: Match) => m.rule.priority ?? 1;

/**
 * The rules that apply to a request (declarativeNetRequest/priority). `rulesets` is in
 * precedence order: static, dynamic, session.
 *
 *  - One rule that isn't modifyHeaders wins: by priority, then action, then ruleset, then
 *    the one added last. If it's a redirect or upgrade that does nothing, none does: the
 *    rules below it don't get their turn.
 *  - Rules on response headers run later. They can't undo a block or redirect, and need a
 *    higher priority than an earlier allow.
 *  - A block, redirect or upgrade leaves no header rules. An allow leaves those with a
 *    higher priority, and is only reported when there are none.
 *
 * `beforeRegex` is called before a regex decides whether a rule matches; it may throw.
 */
export function matchRules(rulesets: Array<{ id: string; rules: Rule[] }>, q: RuleRequest, extensionId: string, beforeRegex: () => void): Match[] {
  const order = new Map(rulesets.map((s, i) => [s.id, i]));
  const rank = (m: Match) => order.get(m.rulesetId)!;
  const matched = rulesets.flatMap((s) => s.rules.filter((rule) => ruleMatches(rule, q, beforeRegex)).map((rule, at) => ({ rule, rulesetId: s.id, at })));
  const winner = (late: boolean): Match | undefined => {
    const [top] = matched
      .filter((m) => m.rule.action.type !== 'modifyHeaders' && readsResponse(m.rule) === late)
      .sort((a, b) => priority(b) - priority(a) || ACTION_RANK[b.rule.action.type] - ACTION_RANK[a.rule.action.type] || rank(a) - rank(b) || b.at - a.at);
    const goes = top && (top.rule.action.type === 'redirect' || top.rule.action.type === 'upgradeScheme');
    return goes && !redirectTarget(top.rule, q.url, extensionId) ? undefined : top;
  };
  let action = winner(false);
  if (!action || isAllow(action)) {
    const late = winner(true);
    if (late && (!action || priority(late) > priority(action))) action = late;
  }
  if (action && !isAllow(action)) return [action];
  const headers = matched
    .filter((m) => m.rule.action.type === 'modifyHeaders' && (!action || priority(m) > priority(action)))
    .sort((a, b) => priority(b) - priority(a) || rank(a) - rank(b) || b.rule.id - a.rule.id);
  return headers.length ? headers : action ? [action] : [];
}

// ------------------------------------------------------------------ validation

const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const validValue = (v: string) => !/[\0\r\n]/.test(v);
const ascii = (s: string) => /^[\x00-\x7f]*$/.test(s);

/** Request headers a rule may append to: the HTTP headers that can hold several values. */
const APPENDABLE = new Set([
  'accept', 'accept-encoding', 'accept-language', 'access-control-request-headers', 'cache-control', 'connection', 'content-language', 'cookie',
  'forwarded', 'if-match', 'if-none-match', 'keep-alive', 'range', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'user-agent', 'via', 'want-digest', 'x-forwarded-for',
]);

const ALL_TYPES = 15;
const DOMAIN_LISTS = ['domains', 'initiatorDomains', 'topDomains', 'requestDomains'] as const;
const EXCLUDED_DOMAIN_LISTS = ['excludedDomains', 'excludedInitiatorDomains', 'excludedTopDomains', 'excludedRequestDomains'] as const;

/** Chrome's errors for a rule (declarativeNetRequest/rules, validation, regex). */
export function validateRule(r: Rule, taken: Set<number>, session: boolean) {
  const fail = (text: string): never => {
    throw new Error(`Rule with id ${r.id} ${text}`);
  };
  const wrong = (key: string) => fail(`specifies an incorrect value for the "${key}" key.`);
  const empty = (key: string) => fail(`cannot have an empty list as the value for ${key} key.`);
  const c = r.condition;
  if (r.id < 1) fail('has an invalid value for id key. This should be greater than or equal to 1.');
  if (taken.has(r.id)) fail('does not have a unique ID.');
  if (!session && (c.tabIds || c.excludedTabIds)) fail('specifies a value for "tabIds" or "excludedTabIds" key. These are only supported for session-scoped rules.');
  if (r.priority !== undefined && r.priority < 1) fail('has an invalid value for priority key. This should be greater than or equal to 1.');
  if (c.domains && c.initiatorDomains) fail('cannot use deprecated field "domains". Use "initiatorDomains" instead.');
  if (c.excludedDomains && c.excludedInitiatorDomains) fail('cannot use deprecated field "excludedDomains". Use "excludedInitiatorDomains" instead.');

  // An empty list is refused, except in an excluded* condition (but not excludedResponseHeaders).
  for (const k of ['resourceTypes', 'requestMethods', 'tabIds', ...DOMAIN_LISTS] as const) if (c[k]?.length === 0) empty(k);
  for (const k of ['responseHeaders', 'excludedResponseHeaders'] as const) if (c[k]?.length === 0) empty(`condition.${k}`);
  const overlap = (a?: unknown[], b?: unknown[]) => a?.some((x) => b?.includes(x));
  if (overlap(c.resourceTypes, c.excludedResourceTypes)) fail('includes and excludes the same resource.');
  if (overlap(c.requestMethods, c.excludedRequestMethods)) fail('includes and excludes the same request method.');
  if (overlap(c.tabIds, c.excludedTabIds)) fail('includes and excludes the same tab ID.');
  if (new Set(c.excludedResourceTypes).size === ALL_TYPES) fail('is not applicable to any resource type.');
  for (const k of [...DOMAIN_LISTS, ...EXCLUDED_DOMAIN_LISTS]) if (c[k]?.some((d) => !ascii(d))) fail(`cannot have non-ascii characters as part of "${k}" key.`);
  for (const k of ['responseHeaders', 'excludedResponseHeaders'] as const) {
    for (const h of c[k] ?? []) {
      if (!TOKEN.test(h.header)) fail(`must specify a valid header name for "condition.${k}" key`);
      if ([...(h.values ?? []), ...(h.excludedValues ?? [])].some((v) => !validValue(v))) fail(`must specify a valid header value for "condition.${k}" key`);
    }
  }
  // Only a header listed without values clashes: with different values, both may name it.
  const bare = (list: HeaderInfo[] = []) => list.filter((h) => !h.values?.length && !h.excludedValues?.length).map((h) => h.header.toLowerCase());
  if (overlap(bare(c.responseHeaders), bare(c.excludedResponseHeaders))) fail('includes and excludes the same response header.');

  if (c.urlFilter !== undefined && c.regexFilter !== undefined) fail('can only specify one of "urlFilter" or "regexFilter" keys.');
  for (const k of ['urlFilter', 'regexFilter'] as const) {
    if (c[k] === '') fail(`cannot have an empty value for ${k} key.`);
    if (c[k] !== undefined && !ascii(c[k])) fail(`cannot have non-ascii characters as part of "${k}" key.`);
  }
  if (c.urlFilter?.startsWith('||*')) wrong('urlFilter');
  const regex = c.regexFilter === undefined ? undefined : compileRegex(c.regexFilter, !!c.isUrlFilterCaseSensitive);
  if (c.regexFilter !== undefined && !regex) wrong('regexFilter');

  const { type, redirect } = r.action;
  if (type === 'allowAllRequests' && !(c.resourceTypes && c.resourceTypes.every((t) => t === 'main_frame' || t === 'sub_frame'))) {
    fail('is an "allowAllRequests" rule and must specify the "resourceTypes" key. It may only include the "main_frame" and "sub_frame" resource types.');
  }
  if (type === 'redirect') validateRedirect(redirect, regex, c.regexFilter, fail, wrong);
  if (type === 'modifyHeaders') {
    const { requestHeaders, responseHeaders } = r.action;
    if (!requestHeaders && !responseHeaders) fail('does not specify a value for "action.requestHeaders" or "action.responseHeaders" key. At least one of these keys must be specified with a non-empty list.');
    if (requestHeaders?.length === 0) empty('action.requestHeaders');
    if (responseHeaders?.length === 0) empty('action.responseHeaders');
    if (requestHeaders && readsResponse(r)) fail('which matches on response headers cannot modify request headers.');
    for (const h of [...(requestHeaders ?? []), ...(responseHeaders ?? [])]) {
      if (!TOKEN.test(h.header)) fail('must specify a valid header name to be modified.');
      if (h.operation === 'remove') {
        if (h.value !== undefined) fail('must not provide a header value for a header to be removed.');
        continue;
      }
      if (h.value === undefined) fail('must provide a value for a header to be appended/set.');
      if (!validValue(h.value!)) fail('must provide a valid header value to be appended/set.');
      if (h.operation === 'append' && requestHeaders?.includes(h) && !APPENDABLE.has(h.header.toLowerCase())) {
        fail('specifies an invalid request header to be appended. Only standard HTTP request headers that can specify multiple values for a single entry are supported.');
      }
    }
  }
}

function validateRedirect(redirect: Rule['action']['redirect'], regex: RegExp | undefined, regexFilter: string | undefined, fail: (text: string) => never, wrong: (key: string) => never) {
  if (!redirect) return wrong('action.redirect');
  // With several, the first of these is used and the rest ignored.
  if (redirect.url !== undefined) {
    let url: URL;
    try {
      url = new URL(redirect.url);
    } catch {
      return fail('does not provide a valid URL for action.redirect.url key.');
    }
    if (url.protocol === 'javascript:') fail('specifies an incorrect value for the "action.redirect.url" key. Redirects to javascript urls are not supported.');
  } else if (redirect.extensionPath !== undefined) {
    if (!redirect.extensionPath.startsWith('/')) wrong('action.redirect.extensionPath');
  } else if (redirect.transform) {
    const t = redirect.transform;
    const key = (k: string) => `action.redirect.transform.${k}`;
    if (t.scheme !== undefined && !['http', 'https', 'ftp', 'chrome-extension'].includes(t.scheme)) {
      fail(`specifies an incorrect value for the "${key('scheme')}" key. Allowed values are: [http, https, ftp, chrome-extension].`);
    }
    if (t.port && !(/^\d+$/.test(t.port) && Number(t.port) <= 65535)) wrong(key('port'));
    if (t.query && !t.query.startsWith('?')) wrong(key('query'));
    if (t.fragment && !t.fragment.startsWith('#')) wrong(key('fragment'));
    if (t.query !== undefined && t.queryTransform) fail(`cannot specify both "${key('query')}" and "${key('queryTransform')}" keys.`);
  } else if (redirect.regexSubstitution !== undefined) {
    if (!regex) return fail('can\'t specify the "regexSubstitution" key without specifying the "regexFilter" key.');
    // A pattern that also matches '' tells how many groups it has.
    const groups = new RegExp(`${regexFilter}|`).exec('')!.length - 1;
    const uses = [...redirect.regexSubstitution.matchAll(/\\(.|$)/g)].map((m) => m[1]);
    if (redirect.regexSubstitution === '' || uses.some((d) => d !== '\\' && !(/\d/.test(d) && Number(d) <= groups))) wrong('action.redirect.regexSubstitution');
  } else wrong('action.redirect');
}

// ------------------------------------------------------------------ limits

export const LIMITS = {
  GUARANTEED_MINIMUM_STATIC_RULES: 30000,
  MAX_NUMBER_OF_DYNAMIC_RULES: 30000,
  MAX_NUMBER_OF_SESSION_RULES: 5000,
  MAX_NUMBER_OF_REGEX_RULES: 1000,
};
const MAX_UNSAFE = 5000;
const SAFE = new Set(['block', 'allow', 'allowAllRequests', 'upgradeScheme']);

/** declarativeNetRequest/limits: regex rules share one limit between dynamic and session rules. */
export function checkLimits(which: 'dynamic' | 'session', rules: Rule[], other: Rule[]) {
  const name = which === 'dynamic' ? 'Dynamic' : 'Session';
  const regexes = (list: Rule[]) => list.filter((r) => r.condition.regexFilter !== undefined).length;
  if (rules.length > (which === 'dynamic' ? LIMITS.MAX_NUMBER_OF_DYNAMIC_RULES : LIMITS.MAX_NUMBER_OF_SESSION_RULES)) throw new Error(`${name} rule count exceeded.`);
  if (rules.filter((r) => !SAFE.has(r.action.type)).length > MAX_UNSAFE) throw new Error(`${name} unsafe rule count exceeded.`);
  if (regexes(rules) + regexes(other) > LIMITS.MAX_NUMBER_OF_REGEX_RULES) throw new Error(`${name} rule count for regex rules exceeded.`);
}

/** testMatchOutcome's request, checked (declarativeNetRequest/conditions). */
export function testRequest(r: Omit<RuleRequest, 'responseHeaders'> & { responseHeaders?: Record<string, unknown> }): RuleRequest {
  if (hostOf(r.url) === undefined) throw new Error('Invalid test request URL.');
  if (r.initiator !== undefined && hostOf(r.initiator) === undefined) throw new Error('Invalid test request initiator.');
  if (r.topUrl !== undefined && hostOf(r.topUrl) === undefined) throw new Error('Invalid test request top URL.');
  if (r.tabId !== undefined && r.tabId < -1) throw new Error('Invalid test request tab ID.');
  const headers = new Map<string, string[]>();
  for (const [name, values] of Object.entries(r.responseHeaders ?? {})) {
    if (values === null || values === undefined) continue;
    if (!TOKEN.test(name)) throw new Error(`Invalid header name "${name}".`);
    if (!Array.isArray(values)) throw new Error(`Values for header "${name}" must be specified as a list.`);
    // Chrome wants each value to be a token: not empty, no spaces, commas or quotes.
    if (values.some((v) => typeof v !== 'string' || !TOKEN.test(v))) throw new Error(`Invalid header value for header "${name}".`);
    headers.set(name.toLowerCase(), [...(headers.get(name.toLowerCase()) ?? []), ...values]);
  }
  return { ...r, responseHeaders: headers };
}

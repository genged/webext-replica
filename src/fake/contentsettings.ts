/**
 * chrome.contentSettings: per-site rules for each content type, measured by
 * contentSettings/basics, contentSettings/patterns and contentSettings/each-type.
 *
 * - Each type has a default (`get` with no matching rule). fullscreen, mouselock, plugins and
 *   unsandboxedPlugins are deprecated: past the schema check, `get` answers undefined and `set`
 *   accepts any pattern and value.
 * - The most specific matching rule wins, whatever order the rules were set in: host first
 *   (exact > *.longer.domain > *.domain > *), then an explicit port over none, then an explicit
 *   scheme over `*`. Identical patterns replace each other (`<all_urls>` is the same as `*://*` with any path).
 * - autoVerify takes only `<all_urls>`. Only cookies take a secondaryPattern; `get` without secondaryUrl uses the primaryUrl.
 * - The extension has no incognito access: incognito scopes and `get({incognito: true})` fail
 *   (`clear` with the incognito scope succeeds).
 * - The replica keeps the rules; it doesn't apply them to pages, cookies or notifications.
 */
import type { Browser } from './browser.js';
import { foundType, signature, validate } from './schema.js';
import { schemas } from '../generated/schemas.js';

/** Each type's answer without a rule (contentSettings/basics). undefined: deprecated. */
const DEFAULTS: Record<string, string | undefined> = {
  autoVerify: 'allow',
  automaticDownloads: 'ask',
  camera: 'ask',
  clipboard: 'ask',
  cookies: 'allow',
  fullscreen: undefined,
  images: 'allow',
  javascript: 'allow',
  location: 'ask',
  microphone: 'ask',
  mouselock: undefined,
  notifications: 'ask',
  plugins: undefined,
  popups: 'block',
  sound: 'allow',
  unsandboxedPlugins: undefined,
};

interface Pattern {
  /** '*' or a scheme; 'file' patterns match one file path. */
  scheme: string;
  /** '*', '*.domain' or an exact host. */
  host: string;
  /** '*' or a port number. */
  port: string;
  path?: string;
  key: string;
}

/** Parse an extension content-settings pattern; errors are Chrome's (contentSettings/patterns). */
export function parsePattern(s: string): Pattern {
  if (s === '<all_urls>') return { scheme: '*', host: '*', port: '*', key: '*://*:*' };
  const sep = s.indexOf('://');
  if (sep < 0) throw new Error('Missing scheme separator.');
  const scheme = s.slice(0, sep);
  if (!['*', 'http', 'https', 'file'].includes(scheme)) throw new Error('Invalid scheme.');
  const rest = s.slice(sep + 3);
  if (scheme === 'file') {
    if (rest.includes('*')) throw new Error('Path wildcards in file URL patterns are not allowed.');
    return { scheme, host: '', port: '*', path: rest, key: `file://${rest}` };
  }
  const slash = rest.indexOf('/');
  const authority = slash < 0 ? rest : rest.slice(0, slash);
  let host = authority;
  let port = '*';
  const m = /^(\[[^\]]*\]|[^:]*)(?::(.*))?$/.exec(authority)!;
  host = m[1].toLowerCase();
  if (!host) throw new Error('Host can not be empty.');
  if (host !== '*' && (host.startsWith('*.') ? host.slice(2) : host).includes('*')) throw new Error('Invalid host wildcard.');
  if (m[2] !== undefined) {
    if (!/^\d+$/.test(m[2]) || Number(m[2]) > 65535) throw new Error('Invalid port.');
    port = String(Number(m[2]));
  }
  if (slash < 0) throw new Error('Empty path.');
  if (rest.slice(slash) !== '/*') throw new Error('Specific paths are not allowed.');
  return { scheme, host, port, key: `${scheme}://${host}:${port}` };
}

function matches(p: Pattern, u: URL): boolean {
  const scheme = u.protocol.slice(0, -1);
  if (p.scheme === 'file') return scheme === 'file' && u.pathname === p.path;
  // A wildcard scheme covers the web and files, not chrome:// pages (contentSettings/basics).
  if (p.scheme === '*' ? !['http', 'https', 'file'].includes(scheme) : p.scheme !== scheme) return false;
  if (scheme === 'file') return p.host === '*';
  const host = u.hostname.toLowerCase();
  if (p.host.startsWith('*.')) {
    const d = p.host.slice(2);
    if (host !== d && !host.endsWith('.' + d)) return false;
  } else if (p.host !== '*' && p.host !== host) return false;
  const port = u.port || (scheme === 'https' ? '443' : '80');
  return p.port === '*' || p.port === port;
}

/** Specificity, compared element by element: host, then port, then scheme. */
function rank(p: Pattern): number[] {
  if (p.scheme === 'file') return [3, 0, 1, 1];
  const host = p.host === '*' ? [0, 0] : p.host.startsWith('*.') ? [1, p.host.split('.').length] : [2, 0];
  return [...host, p.port === '*' ? 0 : 1, p.scheme === '*' ? 0 : 1];
}
function compare(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

interface Rule {
  primary: Pattern;
  secondary?: Pattern;
  setting: string;
}

const WILDCARD = parsePattern('<all_urls>');
const NO_INCOGNITO = 'You do not have permission to access incognito preferences.';

function parseUrl(s: string): URL {
  try {
    return new URL(s);
  } catch {
    throw new Error(`The URL "${s}" is invalid.`);
  }
}

export class ContentSettingsState {
  readonly rules = new Map<string, Rule[]>();
}

export function createContentSettingsApi(b: Browser) {
  const state = (b.contentSettings = new ContentSettingsState());
  const props = schemas.contentSettings.properties as Record<string, { value: [string, { $ref: string }] }>;
  const out: Record<string, unknown> = {};
  for (const [type, prop] of Object.entries(props)) {
    const enumType = prop.value[1].$ref;
    const values: string[] = schemas.contentSettings.types.find((t: { id: string }) => t.id === enumType)?.enum ?? [];
    const deprecated = !(type in DEFAULTS) || DEFAULTS[type] === undefined;
    const rules = () => state.rules.get(type) ?? (state.rules.set(type, []), state.rules.get(type)!);
    const api = (fn: string, impl: (...a: any[]) => unknown) => b.api('contentSettings', fn, impl, { owner: 'ContentSetting', displayOwner: true, behavior: `contentSettings.${type}.${fn}` });

    const setImpl = api('set', (d: { primaryPattern: string; secondaryPattern?: string; setting: string; scope?: string }) => {
      // contentSettings/basics: a deprecated type takes any pattern and value, and keeps nothing.
      if (deprecated) return undefined;
      if (d.scope === 'incognito_session_only') throw new Error(NO_INCOGNITO);
      const primary = parsePattern(d.primaryPattern);
      const secondary = d.secondaryPattern !== undefined ? parsePattern(d.secondaryPattern) : undefined;
      if (secondary && type !== 'cookies') throw new Error('Embedded patterns are not supported for this setting.');
      // contentSettings/each-type: autoVerify is browser-wide.
      if (type === 'autoVerify' && d.primaryPattern !== '<all_urls>') {
        throw new Error("Site-specific settings are not allowed for this type. The URL pattern must be '<all_urls>'.");
      }
      const list = rules();
      const key = (r: { primary: Pattern; secondary?: Pattern }) => `${r.primary.key}|${r.secondary?.key ?? '*://*:*'}`;
      const rule: Rule = { primary, secondary, setting: d.setting };
      const at = list.findIndex((r) => key(r) === key(rule));
      if (at >= 0) list[at] = rule;
      else list.push(rule);
      return undefined;
    });
    // contentSettings/basics: after the schema check (missing or unexpected properties), the
    // binding checks the value against the type's enum before the call goes out, so these
    // errors are synchronous ("Invalid invocation: …") and come before pattern errors.
    const setSig = signature('contentSettings', 'set', 'ContentSetting', true);
    const set = function (this: unknown, ...args: unknown[]) {
      b.gate(`contentSettings.${type}.set`);
      validate(setSig, [...args]);
      const d = args[0] as { setting?: unknown } | undefined;
      if (!deprecated && d && typeof d === 'object' && d.setting !== undefined && d.setting !== null) {
        const v = d.setting;
        const where = "Invalid invocation: Error at property 'setting': ";
        if (typeof v !== 'string') throw new Error(`${where}Invalid type: expected contentSettings.${enumType}, found ${foundType(v)}.`);
        if (!values.includes(v)) throw new Error(`${where}Value must be one of ${[...values].sort().join(', ')}.`);
      }
      return (setImpl as (...a: unknown[]) => unknown).apply(this, args);
    };

    out[type] = {
      get: api('get', (d: { primaryUrl: string; secondaryUrl?: string; incognito?: boolean }) => {
        // contentSettings/basics: a deprecated type answers undefined, whatever the arguments.
        if (deprecated) return undefined;
        if (d.incognito) throw new Error(NO_INCOGNITO);
        const primary = parseUrl(d.primaryUrl);
        const secondary = d.secondaryUrl !== undefined ? parseUrl(d.secondaryUrl) : primary;
        let best: Rule | undefined;
        for (const r of rules()) {
          if (!matches(r.primary, primary) || (r.secondary && !matches(r.secondary, secondary))) continue;
          const c = best ? compare(rank(r.primary), rank(best.primary)) || compare(rank(r.secondary ?? WILDCARD), rank(best.secondary ?? WILDCARD)) : 1;
          if (c > 0) best = r;
        }
        return { setting: best?.setting ?? DEFAULTS[type] };
      }),
      set,
      clear: api('clear', (d: { scope?: string }) => {
        if (d.scope !== 'incognito_session_only') state.rules.delete(type);
        return undefined;
      }),
      getResourceIdentifiers: api('getResourceIdentifiers', () => undefined),
    };
  }
  return out;
}

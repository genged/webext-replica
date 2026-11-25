/**
 * The install prompt's permission warnings (management.getPermissionWarningsById/ByManifest).
 * Every rule here was measured by management/permission-warnings: each API permission alone,
 * the combinations where one warning absorbs another, three manifests that between them hold
 * every warning (which fixes their order), and how host permissions are listed.
 */

import { isIcannSuffix } from './sites.js';

const ALL_HOSTS = 'Read and change all your data on all websites';

/** Permissions that grant access to every page, and so carry the all-hosts warning. */
const FULL_ACCESS = new Set(['debugger', 'pageCapture', 'tabCapture', 'proxy', 'webAuthenticationProxy']);

/** Permissions whose only warning is "Read your browsing history" (absorbed by history and all hosts). */
const READS_HISTORY = ['tabs', 'webNavigation', 'processes', 'declarativeNetRequestFeedback'];

/** Warnings that stand alone, in Chrome's order after the history group and "Block content". */
const SIMPLE: Array<[string, string]> = [
  ['notifications', 'Display notifications'],
  ['@accessibility', ''],
  ['bookmarks', 'Read and change your bookmarks'],
  ['readingList', 'Read and change entries in the reading list'],
  ['@clipboard', ''],
  ['desktopCapture', 'Capture content of your screen'],
  ['downloads', 'Manage your downloads'],
  ['downloads.open', 'Open downloaded files'],
  ['identity.email', 'Know your email address'],
  ['system.storage', 'Identify and eject storage devices'],
  [
    'contentSettings',
    'Change and grant access to features such as geolocation, microphone, camera, cookies, etc., for all your websites and extensions, including this extension.',
  ],
  ['management', 'Manage your apps, extensions, and themes'],
  ['nativeMessaging', 'Communicate with cooperating native applications'],
  ['privacy', 'Change your privacy-related settings'],
  ['tabGroups', 'View and manage your tab groups'],
  ['ttsEngine', 'Read all text spoken using synthesized speech'],
];

/** A pattern's host as the prompt lists it: `*.x` for a subdomain wildcard, '*' for every host, or undefined. */
function promptHost(pattern: string): string | undefined {
  if (pattern === '<all_urls>') return '*';
  const m = /^(\*|https?|wss?):\/\/([^/]*)(\/.*)$/.exec(pattern);
  if (!m) return undefined; // file://, chrome:// and invalid patterns carry no warning
  const host = m[2].toLowerCase().replace(/:\d+$/, '');
  if (host === '*') return '*';
  if (host.startsWith('*.')) {
    // A wildcard over an ICANN public suffix (*.com, *.co.uk, *.uk) is every website; over a
    // private one (*.github.io) it is that suffix's sites (management/permission-warnings).
    return isIcannSuffix(host.slice(2)) ? '*' : host;
  }
  return host.includes('*') ? undefined : host;
}

function hostWarning(patterns: string[]): string | undefined {
  const hosts = new Set<string>();
  for (const p of patterns) {
    const h = promptHost(p);
    if (h === '*') return ALL_HOSTS;
    if (h) hosts.add(h);
  }
  if (!hosts.size) return undefined;
  // Wildcards sort first ('*' < letters): "all b.test sites and a.test".
  const list = [...hosts].sort().map((h) => (h.startsWith('*.') ? `all ${h.slice(2)} sites` : h));
  if (list.length === 1) return `Read and change your data on ${list[0]}`;
  if (list.length === 2) return `Read and change your data on ${list[0]} and ${list[1]}`;
  if (list.length === 3) return `Read and change your data on ${list[0]}, ${list[1]}, and ${list[2]}`;
  return 'Read and change your data on a number of websites';
}

/** The warnings for a set of API permissions and host patterns, in Chrome's order. */
export function permissionWarnings(permissions: Iterable<string>, hostPatterns: Iterable<string>): string[] {
  const p = new Set(permissions);
  const out: string[] = [];
  if (p.has('debugger')) out.push('Access the page debugger backend');
  const allHosts = [...p].some((x) => FULL_ACCESS.has(x));
  const hosts = allHosts ? ALL_HOSTS : hostWarning([...hostPatterns]);
  if (hosts) out.push(hosts);
  const everyHost = hosts === ALL_HOSTS;
  if (p.has('geolocation')) out.push('Detect your physical location');
  // The history group: history absorbs every reader; all hosts absorbs the readers but not
  // history; only tabs (not webNavigation or the others) pairs with sessions.
  if (p.has('history')) out.push('Read and change your browsing history on all your signed-in devices');
  else if (!everyHost) {
    if (p.has('tabs') && p.has('sessions')) out.push('Read your browsing history on all your signed-in devices');
    else if (READS_HISTORY.some((x) => p.has(x))) out.push('Read your browsing history');
    else {
      if (p.has('favicon')) out.push('Read the icons of the websites you visit');
      if (p.has('topSites')) out.push('Read a list of your most frequently visited websites');
    }
  }
  if (p.has('declarativeNetRequest') && !everyHost) out.push('Block content on any page');
  for (const [perm, message] of SIMPLE) {
    if (perm === '@accessibility') {
      const r = p.has('accessibilityFeatures.read');
      const w = p.has('accessibilityFeatures.modify');
      if (r && w) out.push('Read and change your accessibility settings');
      else if (r) out.push('Read your accessibility settings');
      else if (w) out.push('Change your accessibility settings');
    } else if (perm === '@clipboard') {
      const r = p.has('clipboardRead');
      const w = p.has('clipboardWrite');
      if (r && w) out.push('Read and modify data you copy and paste');
      else if (r) out.push('Read data you copy and paste');
      else if (w) out.push('Modify data you copy and paste');
    } else if (p.has(perm)) out.push(message);
  }
  return out;
}

const isHostPattern = (p: string) => p === '<all_urls>' || p.includes('://');

/** The API permissions and host patterns a manifest asks for at install (optional ones excluded). */
export function manifestPermissions(m: Record<string, any>): { permissions: string[]; hosts: string[] } {
  const permissions: string[] = [];
  const hosts: string[] = [];
  for (const p of m.permissions ?? []) {
    // Manifest V2 lists hosts among permissions; V3 has host_permissions and ignores hosts in
    // permissions (management/permission-warnings).
    if (isHostPattern(p)) {
      if (m.manifest_version === 2) hosts.push(p);
    } else permissions.push(p);
  }
  if (m.manifest_version !== 2) hosts.push(...(m.host_permissions ?? []));
  // Content scripts' matches count as hosts (management/permission-warnings).
  for (const cs of Array.isArray(m.content_scripts) ? m.content_scripts : []) if (Array.isArray(cs?.matches)) hosts.push(...cs.matches);
  return { permissions, hosts };
}

/**
 * Why Chrome can't make an extension from this manifest, or undefined
 * (management/permission-warnings: "Failed to create extension from manifest.").
 */
export function manifestProblem(m: Record<string, any>): string | undefined {
  const bad = 'Failed to create extension from manifest.';
  if (typeof m.manifest_version !== 'number' || m.manifest_version < 2) return bad;
  if (typeof m.name !== 'string' || !m.name.trim()) return bad;
  if (typeof m.version !== 'string' || !/^\d+(\.\d+){0,3}$/.test(m.version) || m.version.split('.').some((n: string) => Number(n) > 65535)) return bad;
  // management/permission-warnings: content_scripts must be a list of entries with a matches list.
  if (m.content_scripts !== undefined) {
    if (!Array.isArray(m.content_scripts)) return bad;
    for (const cs of m.content_scripts) {
      if (!cs || typeof cs !== 'object' || !Array.isArray(cs.matches) || cs.matches.some((x: unknown) => typeof x !== 'string')) return bad;
    }
  }
  for (const key of ['permissions', 'host_permissions']) {
    if (m[key] === undefined) continue;
    if (!Array.isArray(m[key]) || m[key].some((x: unknown) => typeof x !== 'string')) return bad;
  }
  return undefined;
}

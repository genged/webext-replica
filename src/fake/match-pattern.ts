/**
 * Parsing a match pattern the way Chrome's URLPattern does: Chrome's message for a bad one, and
 * the form it reports a good one in. Every rule is measured by cases/scripting/register-options.
 * (Other APIs word a bad pattern's error themselves, and contentSettings patterns differ:
 * contentsettings.ts.)
 */
import { domainToASCII } from 'node:url';

/** Scheme → whether it is followed by '://' (a content script can't name ws, chrome, data...). */
const SCHEMES = new Map([['*', true], ['http', true], ['https', true], ['file', true], ['ftp', true], ['uuid-in-package', false]]);

/** The pattern as Chrome gives it back. Throws Chrome's reason when it can't be parsed. */
export function canonicalPattern(pattern: string): string {
  if (pattern === '<all_urls>') return pattern;
  const standard = pattern.indexOf('://');
  const end = standard >= 0 ? standard : pattern.indexOf(':');
  if (end < 0) throw new Error('Missing scheme separator.');
  const scheme = pattern.slice(0, end);
  if (!SCHEMES.has(scheme)) throw new Error('Invalid scheme.'); // case-sensitive
  if (SCHEMES.get(scheme) !== standard >= 0) throw new Error('Wrong scheme type.');
  if (standard < 0) return pattern;
  const rest = pattern.slice(end + 3);
  const slash = rest.indexOf('/');
  // A file pattern's host is dropped; without a slash, all of it is the path (file://x → file:///x).
  if (scheme === 'file') return `file:///${rest.slice(slash + 1)}`;
  if (!rest || slash === 0) throw new Error('Host can not be empty.');
  if (slash < 0) throw new Error('Empty path.');
  // The port goes first: http://x.*:bad/* is an invalid port. '*' is any port, and left out.
  const [, rawHost, port] = /^(\[[^\]]*\]|[^:]*)(?::(.*))?$/.exec(rest.slice(0, slash)) ?? [];
  if (rawHost === undefined) throw new Error('Invalid host.');
  if (port !== undefined && port !== '*' && (scheme === '*' || !/^\d+$/.test(port) || Number(port) > 65535)) throw new Error('Invalid port.');
  const suffix = port === undefined || port === '*' ? '' : `:${port}`;
  if (rawHost === '*') return `${scheme}://*${suffix}${rest.slice(slash)}`;
  const subdomains = rawHost.startsWith('*.');
  const host = subdomains ? rawHost.slice(2) : rawHost;
  if (!host) throw new Error('Host can not be empty.');
  if (host.includes('*')) throw new Error('Invalid host wildcard.');
  // Lowercase and punycode, as in a URL, except that Chrome escapes a space where Node refuses it.
  const labels = host.split(' ').map((part) => domainToASCII(part));
  if (labels.includes('')) throw new Error('Invalid host.');
  return `${scheme}://${subdomains ? '*.' : ''}${labels.join('%20')}${suffix}${rest.slice(slash)}`;
}

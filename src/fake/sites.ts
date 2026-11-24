/**
 * Sites and the Public Suffix List (tldts), with the rules Chrome was measured to use:
 *
 * - A site is the registrable domain, counting the list's private section: x.alice.github.io
 *   belongs to alice.github.io, not github.io (browsingData/public-suffix).
 * - A domain cookie can't be set on a public suffix, ICANN or private, or on an unlisted
 *   single-label TLD such as "test" (cookies/public-suffix).
 * - A host wildcard over an ICANN suffix (*.com, *.co.uk, *.uk) means every website in
 *   permission warnings; one over a private suffix (*.github.io) doesn't
 *   (management/permission-warnings).
 */
import { getDomain, getPublicSuffix, parse } from 'tldts';

const isIp = (host: string) => /^[\d.]+$/.test(host) || host.startsWith('[');

/** The registrable domain (eTLD+1, private suffixes included), or the host itself. */
export function siteOf(host: string): string {
  const h = host.toLowerCase();
  if (isIp(h)) return h;
  return getDomain(h, { allowPrivateDomains: true }) ?? h;
}

/** Is `domain` a public suffix a cookie can't be set on? */
export function isCookieSuffix(domain: string): boolean {
  const d = domain.toLowerCase();
  if (isIp(d)) return false;
  return getPublicSuffix(d, { allowPrivateDomains: true }) === d;
}

/** Is `domain` exactly an ICANN public suffix (com, co.uk, uk)? */
export function isIcannSuffix(domain: string): boolean {
  const p = parse(domain.toLowerCase());
  return !!p.isIcann && p.publicSuffix === domain.toLowerCase();
}

/** Is the host under a suffix the list knows (ICANN or private), unlike .test or localhost? */
export function hasListedSuffix(host: string): boolean {
  const p = parse(host.toLowerCase(), { allowPrivateDomains: true });
  return !!(p.isIcann || p.isPrivate);
}

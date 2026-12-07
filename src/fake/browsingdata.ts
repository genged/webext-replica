/**
 * chrome.browsingData (browsingData/basics). The replica holds cookies, history and downloads,
 * so those are really removed, with Chrome's events; the other data types (cache, storage,
 * service workers, …) have nothing to remove here and just succeed.
 */
import type { Browser } from './browser.js';
import { siteOf } from './sites.js';

interface RemovalOptions {
  since?: number;
  originTypes?: { unprotectedWeb?: boolean; protectedWeb?: boolean; extension?: boolean };
  origins?: string[];
  excludeOrigins?: string[];
}
type DataTypeSet = Record<string, boolean | undefined>;

/**
 * Types that can't be filtered by origin: `origins` or `excludeOrigins` with one of them fails,
 * in remove() and in its shortcut alike. Every other type takes them, the deprecated ones
 * (appcache, pluginData, serverBoundCertificates, and passwords through remove()) included
 * (browsingData/filters-each).
 */
const UNFILTERABLE = new Set(['downloads', 'formData', 'history']);

/**
 * The site an origin's cookies are removed by: http://sub.bd1.test/ removes the cookies of
 * bd1.test and all its subdomains, whatever the scheme (browsingData/basics). Sites follow the
 * Public Suffix List, private section included: sub.a.co.uk covers a.co.uk but not b.co.uk,
 * x.alice.github.io covers alice.github.io but not bob.github.io (browsingData/public-suffix).
 */
const site = siteOf;

/**
 * The host of an origin in `origins`/`excludeOrigins`, or undefined if Chrome refuses it. A URL
 * with a host counts, path and port included, and so does a file: URL (whose host is empty);
 * about:, data: and a scheme alone don't (browsingData/filters-each).
 */
function originHost(origin: string): string | undefined {
  try {
    const u = new URL(origin);
    return u.host || u.protocol === 'file:' ? u.hostname : undefined;
  } catch {
    return undefined;
  }
}

export function createBrowsingDataApi(b: Browser) {
  const remove = (o: RemovalOptions, types: DataTypeSet) => {
    if (o.origins && o.excludeOrigins) throw new Error("Don't set both 'origins' and 'excludeOrigins' at the same time.");
    const sites = (list: string[] | undefined) =>
      list?.map((origin) => {
        const host = originHost(origin);
        if (host === undefined) throw new Error(`'${origin}' is not a valid origin.`);
        return site(host);
      });
    const only = sites(o.origins);
    const except = sites(o.excludeOrigins);
    if ((only || except) && Object.entries(types).some(([k, v]) => v && UNFILTERABLE.has(k))) {
      throw new Error("At least one data type doesn't support filtering by origin.");
    }
    // `since` is compared with the replica's clock (replica.clock), which starts at
    // 2026-01-01, not with the real one: use replica.clock.now() rather than Date.now().
    const since = o.since ?? 0;
    const matches = (domain: string) => (only ? only.includes(site(domain)) : except ? !except.includes(site(domain)) : true);
    // Cookies are web data: only originTypes.unprotectedWeb (the default) removes them, and
    // originTypes: {} none. History and downloads ignore originTypes (browsingData/basics,
    // browsingData/filters-effects).
    const unprotectedWeb = o.originTypes ? !!o.originTypes.unprotectedWeb : true;
    if (types.cookies && unprotectedWeb) b.cookieStore?.removeWhere((c) => c.created >= since && matches(c.domain));
    if (types.history) b.historyStore?.removeSince(since);
    if (types.downloads) b.downloadStore?.eraseSince(since);
    return undefined;
  };
  const one = (fn: string, type: string) => b.api('browsingData', fn, (o: RemovalOptions) => remove(o, { [type]: true }));
  return {
    // browsingData/basics: the "Clear browsing data" dialog's defaults (the last hour).
    settings: b.api('browsingData', 'settings', () => {
      const all = ['cache', 'cacheStorage', 'cookies', 'downloads', 'fileSystems', 'formData', 'history', 'indexedDB', 'localStorage', 'passwords', 'pluginData', 'serviceWorkers'];
      const off = new Set(['formData', 'passwords', 'pluginData']);
      return {
        dataRemovalPermitted: Object.fromEntries(all.map((k) => [k, true])),
        dataToRemove: Object.fromEntries(all.map((k) => [k, !off.has(k)])),
        options: { originTypes: { extension: false, protectedWeb: false, unprotectedWeb: true }, since: b.now - 3600_000 },
      };
    }),
    remove: b.api('browsingData', 'remove', (o: RemovalOptions, types: DataTypeSet) => remove(o, types)),
    removeAppcache: one('removeAppcache', 'appcache'),
    removeCache: one('removeCache', 'cache'),
    removeCacheStorage: one('removeCacheStorage', 'cacheStorage'),
    removeCookies: one('removeCookies', 'cookies'),
    removeDownloads: one('removeDownloads', 'downloads'),
    removeFileSystems: one('removeFileSystems', 'fileSystems'),
    removeFormData: one('removeFormData', 'formData'),
    removeHistory: one('removeHistory', 'history'),
    removeIndexedDB: one('removeIndexedDB', 'indexedDB'),
    removeLocalStorage: one('removeLocalStorage', 'localStorage'),
    removePluginData: one('removePluginData', 'pluginData'),
    removeServiceWorkers: one('removeServiceWorkers', 'serviceWorkers'),
    removeWebSQL: one('removeWebSQL', 'webSQL'),
    // browsingData/basics: removePasswords is refused; remove() with passwords: true is not.
    removePasswords: b.api('browsingData', 'removePasswords', () => {
      throw new Error('Requested data type is deprecated.');
    }),
  };
}

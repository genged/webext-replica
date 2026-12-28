/**
 * Profile data: chrome.cookies, chrome.bookmarks, chrome.history and chrome.sessions, plus
 * chrome.identity and chrome.idle for a profile with no signed-in account. Measured by
 * cases/cookies/basics, cookies/partitioned, cookies/store-id, bookmarks/tree, history/basics, sessions/recently-closed,
 * identity/basics and idle/basics.
 */
import type { Browser, TabState } from './browser.js';
import type { TabStrip } from './tabs.js';
import { hasListedSuffix, isCookieSuffix, siteOf } from './sites.js';

const parseUrl = (s: string): URL | undefined => {
  try {
    return new URL(s);
  } catch {
    return undefined;
  }
};

// ------------------------------------------------------------------ cookies

interface Cookie {
  name: string;
  value: string;
  domain: string;
  hostOnly: boolean;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: string;
  session: boolean;
  expirationDate?: number;
  storeId: string;
  /** cookies/partitioned: set for a partitioned (CHIPS) cookie; part of the cookie's identity. */
  partitionKey?: { hasCrossSiteAncestor: boolean; topLevelSite: string };
  /**
   * The order cookies entered the store. browsingData/basics: removal events come in this order,
   * and a cookie set again with the same value moves to the end of it.
   */
  seq: number;
  /** Creation order, for getAll's ordering. cookies/same-site: kept by a same-value overwrite. */
  born: number;
  /**
   * Creation time (ms), for browsingData's `since`. browsingData/basics: an overwrite with the
   * same value keeps it; one with a new value gives the cookie a new creation time.
   */
  created: number;
}

/** cookies/basics: an expiry is capped at 400 days from now (RFC 6265bis). */
const MAX_AGE_S = 400 * 86400;

type KeyArg = { topLevelSite?: string; hasCrossSiteAncestor?: boolean } | undefined;
/** A `partitionKey` argument: `site` is the key Chrome stores, `raw` the topLevelSite as written. */
interface Key {
  site: string;
  raw: string;
  cross?: boolean;
}

/**
 * Reads a `partitionKey` argument (cookies/partitioned). No key, or an empty topLevelSite, means
 * unpartitioned cookies (undefined). `{}` is 'any': getAll then returns every partition, and the
 * other functions treat it as no key. A topLevelSite is reduced to its site: scheme and
 * registrable domain, without port or path (https://www.sub.top.test/path -> https://top.test).
 * Each function words the errors its own way.
 */
function partitionKeyOf(pk: KeyArg, fn: 'get' | 'getAll' | 'set' | 'remove'): Key | 'any' | undefined {
  if (pk === undefined) return undefined;
  const { topLevelSite: raw, hasCrossSiteAncestor: cross } = pk;
  if (raw === undefined) {
    if (cross === undefined) return 'any';
    throw new Error(fn === 'set' ? 'CookiePartitionKey.topLevelSite is not present when CookiePartitionKey.hasCrossSiteAncestor is present.' : 'CookiePartitionKey.topLevelSite unexpectedly not present.');
  }
  if (raw === '') {
    if (cross) throw new Error(fn === 'set' ? 'CookiePartitionKey.hasCrossSiteAncestor is invalid.' : 'partitionKey with empty topLevelSite unexpectedly has a cross-site ancestor value of true.');
    return undefined;
  }
  const u = parseUrl(raw);
  if (!u) throw new Error(fn === 'get' || fn === 'set' ? 'Invalid value for CookiePartitionKey.topLevelSite.' : 'Cannot deserialize opaque origin to CookiePartitionKey');
  return { site: `${u.protocol}//${siteOf(u.hostname)}`, raw, cross };
}

export function createCookiesApi(b: Browser) {
  let cookies: Cookie[] = [];
  let seq = 0;
  // cookies/store-id: a result repeats the storeId that was asked for ('' stays ''); onChanged says '0'.
  const pub = (c: Cookie, storeId = '0') => {
    const { seq: _s, born: _b, created: _c, ...rest } = c;
    return { ...rest, storeId, ...(c.session ? {} : { expirationDate: c.expirationDate }) } as chrome.cookies.Cookie;
  };
  /**
   * cookies/store-id: the only store is '0', and '' also means it. Anything else is an error,
   * '1' too (incognito's store, which exists only while an incognito window the extension may
   * see is open). Chrome checks the URL first, then the store, then the partition key.
   */
  const storeOf = (id: string | undefined) => {
    if (id !== undefined && id !== '0' && id !== '') throw new Error(`Invalid cookie store id: "${id}".`);
    return id ?? '0';
  };
  const siteOfUrl = (u: URL) => `${u.protocol}//${siteOf(u.hostname)}`;
  const changed = (cookie: Cookie, removed: boolean, cause: string) => b.event('cookies.onChanged').dispatch({ cause, cookie: pub(cookie), removed });
  const domainMatch = (c: Cookie, host: string) => (c.hostOnly ? host === c.domain : host === c.domain.slice(1) || host.endsWith(c.domain));
  const pathMatch = (cookiePath: string, path: string) => path === cookiePath || path.startsWith(cookiePath.endsWith('/') ? cookiePath : cookiePath + '/');
  const forUrl = (u: URL) => cookies.filter((c) => domainMatch(c, u.hostname) && pathMatch(c.path, u.pathname) && (!c.secure || u.protocol === 'https:'));
  /** RFC 6265 order: longer paths first, then earlier creation. */
  const sorted = (list: Cookie[]) => [...list].sort((x, y) => y.path.length - x.path.length || x.born - y.born);
  const alive = () => {
    const now = b.now / 1000;
    cookies = cookies.filter((c) => c.session || c.expirationDate! > now);
  };
  const urlOf = (s: string) => {
    const u = parseUrl(s);
    if (!u) throw new Error(`Invalid url: "${s}".`);
    return u;
  };
  // browsingData removes cookies in creation order, each with onChanged 'explicit' (browsingData/basics).
  b.cookieStore = {
    removeWhere: (pred) => {
      alive();
      for (const c of [...cookies].sort((x, y) => x.seq - y.seq)) {
        if (!pred({ domain: c.domain.replace(/^\./, ''), created: c.created })) continue;
        cookies = cookies.filter((x) => x !== c);
        changed(c, true, 'explicit');
      }
    },
  };
  return {
    get: b.api('cookies', 'get', (d: { url: string; name: string; storeId?: string; partitionKey?: KeyArg }) => {
      alive();
      const u = urlOf(d.url);
      const storeId = storeOf(d.storeId);
      const key = partitionKeyOf(d.partitionKey, 'get');
      // cookies/partitioned: without a key (or with {}), only an unpartitioned cookie. With one,
      // only a cookie of that partition: the topLevelSite must be spelled as the bare site
      // (https://top.test/ finds nothing), and a missing hasCrossSiteAncestor means false when
      // the URL is on the key's site, and true otherwise.
      const inPartition = (c: Cookie) =>
        key === undefined || key === 'any'
          ? !c.partitionKey
          : c.partitionKey?.topLevelSite === key.raw && c.partitionKey.hasCrossSiteAncestor === (key.cross ?? siteOfUrl(u) !== key.site);
      const found = sorted(forUrl(u).filter((c) => c.name === d.name && inPartition(c)))[0];
      return found ? pub(found, storeId) : null;
    }),
    getAll: b.api('cookies', 'getAll', (d: { url?: string; name?: string; domain?: string; path?: string; secure?: boolean; session?: boolean; storeId?: string; partitionKey?: KeyArg }) => {
      alive();
      let list = d.url ? forUrl(urlOf(d.url)) : cookies;
      const storeId = storeOf(d.storeId);
      const key = partitionKeyOf(d.partitionKey, 'getAll');
      // cookies/partitioned: no key means unpartitioned cookies only, {} means all of them, and a
      // key means that partition's cookies only, with either hasCrossSiteAncestor unless it's given.
      if (key === undefined) list = list.filter((c) => !c.partitionKey);
      else if (key !== 'any') list = list.filter((c) => c.partitionKey?.topLevelSite === key.site && (key.cross === undefined || c.partitionKey.hasCrossSiteAncestor === key.cross));
      if (d.name !== undefined) list = list.filter((c) => c.name === d.name);
      if (d.domain !== undefined) {
        const dom = d.domain.replace(/^\./, '');
        list = list.filter((c) => {
          const cd = c.domain.replace(/^\./, '');
          return cd === dom || cd.endsWith('.' + dom);
        });
      }
      // cookies/get-all-filters: path matches exactly ('/deep' is not '/deep/', '' matches nothing), and
      // url still applies on top of it. secure and session match the cookie's own flags; null is no filter.
      if (d.path !== undefined) list = list.filter((c) => c.path === d.path);
      if (d.secure !== undefined) list = list.filter((c) => c.secure === d.secure);
      if (d.session !== undefined) list = list.filter((c) => c.session === d.session);
      return sorted(list).map((c) => pub(c, storeId));
    }),
    set: b.api('cookies', 'set', (d: { url: string; name?: string; value?: string; domain?: string; path?: string; secure?: boolean; httpOnly?: boolean; sameSite?: string; expirationDate?: number; storeId?: string; partitionKey?: KeyArg }) => {
      alive();
      const u = urlOf(d.url);
      const storeId = storeOf(d.storeId);
      const key = partitionKeyOf(d.partitionKey, 'set');
      const name = d.name ?? '';
      let partitionKey: Cookie['partitionKey'];
      if (key !== undefined && key !== 'any') {
        // cookies/partitioned: hasCrossSiteAncestor defaults to false when the URL is on the
        // key's site and to true otherwise; false is refused for another site's key. A
        // partitioned cookie must be Secure.
        const firstParty = siteOfUrl(u) === key.site;
        if (key.cross === false && !firstParty) throw new Error('partitionKey has a first party value for hasCrossSiteAncestor when the url and the topLevelSite are not first party.');
        if (!d.secure) throw new Error(`Failed to parse or set cookie named "${name}".`);
        partitionKey = { hasCrossSiteAncestor: key.cross ?? !firstParty, topLevelSite: key.site };
      }
      const samePartition = (c: Cookie) => c.partitionKey?.topLevelSite === partitionKey?.topLevelSite && c.partitionKey?.hasCrossSiteAncestor === partitionKey?.hasCrossSiteAncestor;
      let domain = u.hostname;
      let hostOnly = true;
      if (d.domain !== undefined) {
        const dom = d.domain.replace(/^\./, '');
        // cookies/public-suffix: not on a public suffix (co.uk, github.io, an unlisted TLD).
        if ((u.hostname !== dom && !u.hostname.endsWith('.' + dom)) || isCookieSuffix(dom)) throw new Error(`Failed to parse or set cookie named "${name}".`);
        domain = '.' + dom;
        hostOnly = false;
      }
      // cookies/same-site: SameSite=None needs Secure, also on an https:// URL; the cookie that was
      // there stays. null is the same as leaving sameSite out.
      if (d.sameSite === 'no_restriction' && !d.secure) throw new Error(`Failed to parse or set cookie named "${name}".`);
      // The default path is the URL's directory (RFC 6265 default-path).
      const path = d.path ?? (u.pathname.lastIndexOf('/') > 0 ? u.pathname.slice(0, u.pathname.lastIndexOf('/')) : '/');
      const now = b.now / 1000;
      const session = d.expirationDate === undefined;
      const expirationDate = session ? undefined : Math.min(d.expirationDate!, now + MAX_AGE_S);
      // cookies/partitioned: a cookie only replaces one in its own partition.
      const old = cookies.find((c) => c.name === name && c.domain === domain && c.path === path && samePartition(c));
      if (!session && expirationDate! <= now) {
        // cookies/basics: an already-expired cookie is not set (result null).
        if (old) {
          cookies = cookies.filter((c) => c !== old);
          changed(old, true, 'expired_overwrite');
        }
        return null;
      }
      const cookie: Cookie = {
        domain,
        ...(session ? {} : { expirationDate }),
        hostOnly,
        httpOnly: !!d.httpOnly,
        name,
        ...(partitionKey ? { partitionKey } : {}),
        path,
        sameSite: d.sameSite ?? 'unspecified',
        secure: !!d.secure,
        session,
        storeId: '0',
        value: d.value ?? '',
        seq: ++seq,
        // cookies/same-site: a cookie set again with the same value keeps its creation time, and
        // so its place in getAll, also when sameSite changed.
        born: old && old.value === (d.value ?? '') ? old.born : seq,
        created: old && old.value === (d.value ?? '') ? old.created : b.now,
      };
      if (old) {
        cookies = cookies.filter((c) => c !== old);
        changed(old, true, 'overwrite');
      }
      cookies.push(cookie);
      changed(cookie, false, 'explicit');
      // cookies/partitioned: the cookie is set under the key's site, but Chrome then looks it up
      // by the topLevelSite as written, so a key that isn't spelled as the bare site answers null.
      if (key !== undefined && key !== 'any' && key.raw !== key.site) return null;
      return pub(cookie, storeId);
    }),
    remove: b.api('cookies', 'remove', (d: { url: string; name: string; storeId?: string; partitionKey?: KeyArg }) => {
      alive();
      const u = urlOf(d.url);
      const storeId = storeOf(d.storeId);
      const key = partitionKeyOf(d.partitionKey, 'remove');
      // cookies/partitioned: every cookie with the name that the URL matches is removed, on any
      // path. The unpartitioned ones always are, also when a key is given; the key adds its own
      // partition's cookies (hasCrossSiteAncestor defaults to true here), after the unpartitioned.
      const inKey = (c: Cookie) => key !== undefined && key !== 'any' && c.partitionKey?.topLevelSite === key.site && c.partitionKey.hasCrossSiteAncestor === (key.cross ?? true);
      const victims = forUrl(u)
        .filter((c) => c.name === d.name && (!c.partitionKey || inKey(c)))
        .sort((x, y) => Number(!!x.partitionKey) - Number(!!y.partitionKey) || x.seq - y.seq);
      for (const victim of victims) {
        cookies = cookies.filter((c) => c !== victim);
        changed(victim, true, 'explicit');
      }
      // cookies/basics: removing a missing cookie still answers with the details.
      return { name: d.name, ...(d.partitionKey !== undefined ? { partitionKey: d.partitionKey } : {}), storeId, url: d.url };
    }),
    // cookies/partition-key: a top frame's key is its own site, with no cross-site ancestor.
    getPartitionKey: b.api('cookies', 'getPartitionKey', (d: { tabId?: number; frameId?: number; documentId?: string }) => {
      if (d.tabId === undefined && d.documentId === undefined) throw new Error('Either `documentId` or `tabId` must be specified.');
      const t = d.tabId !== undefined ? b.tabs.get(d.tabId) : [...b.tabs.values()].find((x) => x.documentId === d.documentId);
      if (!t) throw new Error(d.tabId !== undefined ? 'Invalid `tabId`.' : 'Invalid `documentId`.');
      if ((d.frameId ?? 0) !== 0) throw new Error('Invalid `frameId`.');
      const u = parseUrl(t.url);
      // cookies/public-suffix: an http:// page under a listed suffix (example.com, a.co.uk,
      // alice.github.io) has no serializable key in Chrome; localhost and unlisted TLDs (.test)
      // do. https:// can't be recorded (the recorder's server is plain HTTP), so there the key
      // is the site, as for http://bd1.test, which is not measured.
      if (u && u.protocol === 'http:' && hasListedSuffix(u.hostname)) throw new Error('PartitionKey requested is not serializable.');
      return { partitionKey: { hasCrossSiteAncestor: false, topLevelSite: u ? `${u.protocol}//${siteOf(u.hostname)}` : '' } };
    }),
    getAllCookieStores: b.api('cookies', 'getAllCookieStores', () => [{ id: '0', tabIds: [...b.windows.values()].flatMap((w) => w.tabs) }]),
    onChanged: b.event('cookies.onChanged'),
  };
}

// ------------------------------------------------------------------ bookmarks

interface BookmarkNode {
  id: string;
  parentId?: string;
  title: string;
  url?: string;
  dateAdded: number;
  dateGroupModified?: number;
  folderType?: string;
  children?: string[];
}

const ROOTS = ['0', '1', '2'];

export function createBookmarksApi(b: Browser) {
  const nodes = new Map<string, BookmarkNode>();
  const t0 = b.now;
  nodes.set('0', { id: '0', title: '', dateAdded: t0, children: ['1', '2'] });
  nodes.set('1', { id: '1', parentId: '0', title: 'Bookmarks bar', dateAdded: t0, folderType: 'bookmarks-bar', children: [] });
  nodes.set('2', { id: '2', parentId: '0', title: 'Other bookmarks', dateAdded: t0, folderType: 'other', children: [] });
  let next = 5; // a fresh profile's first bookmark (3 and 4 are Chrome's hidden folders)
  const created: string[] = [];

  const find = (id: string, msg = "Can't find bookmark for id.") => {
    const n = nodes.get(String(id));
    if (!n) throw new Error(msg);
    return n;
  };
  const indexOf = (n: BookmarkNode) => (n.parentId === undefined ? undefined : nodes.get(n.parentId)!.children!.indexOf(n.id));
  const view = (n: BookmarkNode, opts: { children?: boolean; position?: boolean } = {}): Record<string, unknown> => {
    const position = opts.position ?? true;
    const out: Record<string, unknown> = {};
    if (opts.children && n.children) out.children = n.children.map((c) => view(nodes.get(c)!, { children: true }));
    out.dateAdded = n.dateAdded;
    if (n.dateGroupModified !== undefined) out.dateGroupModified = n.dateGroupModified;
    if (n.folderType) out.folderType = n.folderType;
    out.id = n.id;
    if (position && n.parentId !== undefined) {
      out.index = indexOf(n);
      out.parentId = n.parentId;
    }
    out.syncing = false;
    out.title = n.title;
    if (n.url !== undefined) out.url = n.url;
    return out;
  };
  const touch = (folderId: string) => (nodes.get(folderId)!.dateGroupModified = b.now);
  const noRoots = (id: string) => {
    if (ROOTS.includes(String(id))) throw new Error("Can't modify the root bookmark folders.");
  };
  const checkUrl = (url: string | undefined) => {
    if (url !== undefined && !parseUrl(url)) throw new Error('Invalid URL.');
  };
  const dropTree = (n: BookmarkNode) => {
    for (const c of n.children ?? []) dropTree(nodes.get(c)!);
    nodes.delete(n.id);
  };
  const removeNode = (id: string, recursive: boolean) => {
    noRoots(id);
    const n = find(id);
    if (!recursive && n.children?.length) throw new Error("Can't remove non-empty folder (use recursive to force).");
    const parent = nodes.get(n.parentId!)!;
    const index = parent.children!.indexOf(n.id);
    const node = view(n, { children: true, position: false });
    if (!n.children) delete node.children;
    parent.children!.splice(index, 1);
    touch(parent.id);
    dropTree(n);
    b.event('bookmarks.onRemoved').dispatch(n.id, { index, node, parentId: parent.id });
    return undefined;
  };
  return {
    getTree: b.api('bookmarks', 'getTree', () => [view(nodes.get('0')!, { children: true })]),
    ...(() => {
      // bookmarks/sort: Chromium's SortComparator puts folders first, then orders titles with
      // the locale's collator.
      b.sortBookmarks = (folderId: string) => {
        const folder = find(folderId);
        if (!folder.children) throw new Error(`replica.user.sortBookmarks: ${folderId} is not a folder`);
        const collator = new Intl.Collator(b.uiLocale);
        folder.children.sort((x, y) => {
          const a = nodes.get(x)!;
          const c = nodes.get(y)!;
          if (!!a.children !== !!c.children) return a.children ? -1 : 1;
          return collator.compare(a.title, c.title);
        });
        b.event('bookmarks.onChildrenReordered').dispatch(folder.id, { childIds: [...folder.children] });
      };
      return {};
    })(),
    getSubTree: b.api('bookmarks', 'getSubTree', (id: string) => [view(find(id), { children: true })]),
    get: b.api('bookmarks', 'get', (ids: string | string[]) => (Array.isArray(ids) ? ids : [ids]).map((id) => view(find(id)))),
    getChildren: b.api('bookmarks', 'getChildren', (id: string) => (find(id).children ?? []).map((c) => view(nodes.get(c)!))),
    getRecent: b.api('bookmarks', 'getRecent', (n: number) =>
      created
        .map((id) => nodes.get(id))
        .filter((x): x is BookmarkNode => !!x && x.url !== undefined)
        .reverse()
        .sort((x, y) => y.dateAdded - x.dateAdded)
        .slice(0, n)
        .map((x) => view(x)),
    ),
    search: b.api('bookmarks', 'search', (q: string | { query?: string; url?: string; title?: string }) => {
      const p = typeof q === 'string' ? { query: q } : q;
      // bookmarks/search-query: the query splits into words at anything but letters and digits
      // (quotes make no phrase); every word must be in the title or the URL, ignoring case and
      // accents, anywhere in it. A query with no words finds nothing; no query, everything.
      const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
      const words = p.query === undefined ? undefined : fold(p.query).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      if (words && !words.length) return [];
      // bookmarks/search-query: url is canonicalized first, and one that isn't a URL matches nothing.
      const url = p.url === undefined ? undefined : parseUrl(p.url)?.href ?? null;
      if (url === null) return [];
      // bookmarks/search-query: folders match too, never the roots, in tree order.
      const out: BookmarkNode[] = [];
      const walk = (n: BookmarkNode) => {
        if (!ROOTS.includes(n.id)) out.push(n);
        for (const c of n.children ?? []) walk(nodes.get(c)!);
      };
      walk(nodes.get('0')!);
      return out
        .filter((n) => !words || words.every((w) => fold(n.title).includes(w) || (n.url !== undefined && fold(n.url).includes(w))))
        .filter((n) => url === undefined || n.url === url)
        // bookmarks/search-query: title is the whole title, case and all.
        .filter((n) => p.title === undefined || n.title === p.title)
        .map((n) => view(n));
    }),
    create: b.api('bookmarks', 'create', (d: { parentId?: string; index?: number; title?: string; url?: string }) => {
      // bookmarks/tree: without a parent, a bookmark goes to "Other bookmarks".
      const parent = find(d.parentId ?? '2', "Can't find parent bookmark for id.");
      if (!parent.children) throw new Error("Can't find parent bookmark for id.");
      checkUrl(d.url);
      const n: BookmarkNode = { id: String(next++), parentId: parent.id, title: d.title ?? '', dateAdded: b.now };
      if (d.url !== undefined) n.url = new URL(d.url).href;
      else {
        n.children = [];
        n.dateGroupModified = b.now;
      }
      nodes.set(n.id, n);
      created.push(n.id);
      const index = d.index === undefined || d.index > parent.children.length ? parent.children.length : d.index;
      parent.children.splice(index, 0, n.id);
      touch(parent.id);
      b.event('bookmarks.onCreated').dispatch(n.id, view(n));
      return view(n);
    }),
    update: b.api('bookmarks', 'update', (id: string, changes: { title?: string; url?: string }) => {
      noRoots(id);
      const n = find(id);
      checkUrl(changes.url);
      if (changes.title !== undefined) n.title = changes.title;
      if (changes.url !== undefined && n.url !== undefined) n.url = new URL(changes.url).href;
      b.event('bookmarks.onChanged').dispatch(n.id, { title: n.title, ...(n.url !== undefined ? { url: n.url } : {}) });
      return view(n);
    }),
    move: b.api('bookmarks', 'move', (id: string, dest: { parentId?: string; index?: number }) => {
      noRoots(id);
      const n = find(id);
      const oldParent = nodes.get(n.parentId!)!;
      const oldIndex = oldParent.children!.indexOf(n.id);
      const parent = dest.parentId === undefined ? oldParent : find(dest.parentId, "Can't find parent bookmark for id.");
      let index = dest.index ?? parent.children!.length;
      // The index counts positions before the move (BookmarkModel::Move).
      if (parent === oldParent && index > oldIndex) index--;
      oldParent.children!.splice(oldIndex, 1);
      index = Math.min(index, parent.children!.length);
      parent.children!.splice(index, 0, n.id);
      n.parentId = parent.id;
      touch(oldParent.id);
      touch(parent.id);
      b.event('bookmarks.onMoved').dispatch(n.id, { index, oldIndex, oldParentId: oldParent.id, parentId: parent.id });
      return view(n);
    }),
    remove: b.api('bookmarks', 'remove', (id: string) => removeNode(id, false)),
    removeTree: b.api('bookmarks', 'removeTree', (id: string) => removeNode(id, true)),
    onCreated: b.event('bookmarks.onCreated'),
    onChanged: b.event('bookmarks.onChanged'),
    onMoved: b.event('bookmarks.onMoved'),
    onRemoved: b.event('bookmarks.onRemoved'),
  };
}

// ------------------------------------------------------------------ history

interface Visit {
  visitId: number;
  visitTime: number;
  transition: string;
}
interface HistoryEntry {
  id: number;
  url: string;
  title: string;
  typedCount: number;
  visits: Visit[];
}

export function createHistoryApi(b: Browser) {
  let entries: HistoryEntry[] = [];
  // history/basics: IDs keep counting after deleteUrl (a new URL gets 3 after 2 was
  // deleted), and start over at 1 after deleteAll.
  let lastId = 0;
  let lastVisit = 0;
  const nextId = () => ++lastId;
  const nextVisit = () => ++lastVisit;
  const item = (e: HistoryEntry) => ({
    id: String(e.id),
    lastVisitTime: e.visits[e.visits.length - 1]?.visitTime,
    title: e.title,
    typedCount: e.typedCount,
    url: e.url,
    visitCount: e.visits.length,
  });
  const visit = (url: string) => {
    let e = entries.find((x) => x.url === url);
    // history/basics: a URL's first visit counts as typed; later ones as links.
    const first = !e;
    if (!e) entries.push((e = { id: nextId(), url, title: '', typedCount: 1, visits: [] }));
    e.visits.push({ visitId: nextVisit(), visitTime: b.now, transition: first ? 'typed' : 'link' });
    b.event('history.onVisited').dispatch(item(e));
  };
  b.commitHooks.push((t: TabState) => {
    if (/^https?:/.test(t.url)) visit(t.url);
  });
  const removed = (allHistory: boolean, urls: string[]) => b.event('history.onVisitRemoved').dispatch({ allHistory, urls });
  const deleteAll = () => {
    entries = [];
    lastId = 0;
    lastVisit = 0;
    removed(true, []);
  };
  /** Remove visits in [start, end]; onVisitRemoved lists the URLs left without visits. */
  const deleteRange = (start: number, end: number, quietIfNone = false) => {
    const urls: string[] = [];
    for (const e of entries) {
      const before = e.visits.length;
      e.visits = e.visits.filter((v) => v.visitTime < start || v.visitTime > end);
      if (e.visits.length < before && !e.visits.length) urls.push(e.url);
    }
    entries = entries.filter((e) => e.visits.length);
    if (!urls.length && quietIfNone) return;
    removed(false, urls);
  };
  // browsingData/basics: since 0 is all history (allHistory: true); otherwise a range, with no
  // event when nothing in it was removed.
  b.historyStore = { removeSince: (since) => (since > 0 ? deleteRange(since, Infinity, true) : deleteAll()) };
  return {
    addUrl: b.api('history', 'addUrl', (d: { url: string }) => {
      if (!parseUrl(d.url)) throw new Error('Url is invalid.');
      visit(new URL(d.url).href);
      return undefined;
    }),
    search: b.api('history', 'search', (q: { text: string; startTime?: number; endTime?: number; maxResults?: number }) => {
      const start = q.startTime ?? b.now - 86400_000;
      const end = q.endTime ?? Infinity;
      const text = q.text.toLowerCase();
      // history/search-end-time: a page matches when any of its visits is in [startTime, endTime),
      // and pages are ordered by their newest visit in there. lastVisitTime and visitCount still
      // describe all visits. Visits in one millisecond of the virtual clock: the later one is newer,
      // as in Chrome, whose visit times have fractions of a millisecond (history/search-no-wait).
      return entries
        .map((e) => ({ item: item(e), newest: e.visits.filter((v) => v.visitTime >= start && v.visitTime < end).at(-1) }))
        .filter((x): x is { item: ReturnType<typeof item>; newest: Visit } => x.newest !== undefined)
        .filter(({ item: i }) => !text || i.url.toLowerCase().includes(text) || i.title.toLowerCase().includes(text))
        .sort((x, y) => y.newest.visitTime - x.newest.visitTime || y.newest.visitId - x.newest.visitId)
        .map((x) => x.item)
        .slice(0, q.maxResults ?? 100);
    }),
    getVisits: b.api('history', 'getVisits', (d: { url: string }) => {
      const e = entries.find((x) => x.url === d.url);
      return (e?.visits ?? []).map((v) => ({ id: String(e!.id), isLocal: true, referringVisitId: '0', transition: v.transition, visitId: String(v.visitId), visitTime: v.visitTime }));
    }),
    deleteUrl: b.api('history', 'deleteUrl', (d: { url: string }) => {
      entries = entries.filter((e) => e.url !== d.url);
      removed(false, [d.url]);
      return undefined;
    }),
    deleteRange: b.api('history', 'deleteRange', (r: { startTime: number; endTime: number }) => {
      deleteRange(r.startTime, r.endTime);
      return undefined;
    }),
    deleteAll: b.api('history', 'deleteAll', () => {
      deleteAll();
      return undefined;
    }),
    onVisited: b.event('history.onVisited'),
    onVisitRemoved: b.event('history.onVisitRemoved'),
  };
}

// ------------------------------------------------------------------ sessions

interface ClosedTab {
  sessionId: string;
  lastModified: number;
  windowId: number;
  index: number;
  url: string;
  title: string;
  pinned: boolean;
}

export function createSessionsApi(b: Browser, strip: TabStrip) {
  const closed: ClosedTab[] = [];
  let nextSession = 1;
  const changed = () => b.event('sessions.onChanged').dispatch();
  const saved = (t: TabState) => !!t.url && !/^(chrome|about):/.test(t.url);
  b.closeHooks.push((t, windowId, index) => {
    if (!saved(t)) return;
    closed.unshift({ sessionId: String(nextSession++), lastModified: Math.floor(b.now / 1000), windowId, index, url: t.url, title: t.title, pinned: t.pinned });
    changed();
  });
  // sessions/changed-on-window-close: closing a window with a web, extension or data: page
  // fires onChanged once, before tabs.onRemoved and windows.onRemoved. sessions/get-devices:
  // a window with only the New Tab page fires none. (The closed window
  // itself isn't listed by getRecentlyClosed here: not recorded.)
  b.windowCloseHooks.push((tabs) => {
    if (tabs.some(saved)) changed();
  });
  // sessions/recently-closed: a closed tab is reported with windowId and groupId 0.
  const closedTab = (c: ClosedTab) => ({
    active: false,
    autoDiscardable: false,
    discarded: false,
    favIconUrl: '',
    frozen: false,
    groupId: 0,
    highlighted: false,
    incognito: false,
    index: c.index,
    lastAccessed: 0,
    pinned: c.pinned,
    selected: false,
    sessionId: c.sessionId,
    title: c.title,
    url: c.url,
    windowId: 0,
  });
  return {
    MAX_SESSION_RESULTS: 25,
    getRecentlyClosed: b.api('sessions', 'getRecentlyClosed', (f: { maxResults?: number } = {}) =>
      closed.slice(0, f?.maxResults ?? 25).map((c) => ({ lastModified: c.lastModified, tab: closedTab(c) })),
    ),
    restore: b.api('sessions', 'restore', async (sessionId?: string) => {
      const i = sessionId === undefined ? 0 : closed.findIndex((c) => c.sessionId === sessionId);
      if (i < 0 || !closed[i]) throw new Error(`Invalid session id: "${sessionId}".`);
      const [c] = closed.splice(i, 1);
      const windowId = b.windows.has(c.windowId) ? c.windowId : undefined;
      const tab = await (b.chrome as typeof chrome).tabs.create({ windowId, index: c.index, url: c.url, active: true, pinned: c.pinned });
      const t = b.tabs.get(tab.id!)!;
      t.url = c.url;
      t.title = c.title;
      changed();
      changed();
      return { lastModified: Math.floor(b.now / 1000), tab: strip.toTab(t) };
    }),
    // sessions/get-devices: there are no synced devices, whatever the filter, and the call fires
    // no onChanged (the one sessions/recently-closed shows after it comes from its quiet
    // windows.remove).
    getDevices: b.api('sessions', 'getDevices', () => []),
    onChanged: b.event('sessions.onChanged'),
  };
}

// ------------------------------------------------------------------ identity, idle

export function createIdentityApi(b: Browser) {
  return {
    getRedirectURL: b.api('identity', 'getRedirectURL', (path?: string) => `https://${b.extensionId}.chromiumapp.org/${path ?? ''}`, { sync: true }),
    getProfileUserInfo: b.api('identity', 'getProfileUserInfo', () => ({ email: '', id: '' })),
    getAccounts: b.api('identity', 'getAccounts', () => []), // identity/accounts: nobody signed in
    getAuthToken: b.api('identity', 'getAuthToken', () => {
      // identity/basics: no oauth2 key (and no signed-in account).
      if (!b.manifest.oauth2) throw new Error('Invalid OAuth2 Client ID.');
      throw b.unsupported('identity.getAuthToken');
    }),
    launchWebAuthFlow: b.api('identity', 'launchWebAuthFlow', (d: { url: string; interactive?: boolean }) => {
      if (!d.interactive) {
        throw new Error(
          'User interaction required. Try setting `abortOnLoadForNonInteractive` and `timeoutMsForNonInteractive` if multiple navigations are required, or if code is used for redirects in the authorization page after it\'s loaded.',
        );
      }
      throw b.unsupported('identity.launchWebAuthFlow');
    }),
    clearAllCachedAuthTokens: b.api('identity', 'clearAllCachedAuthTokens', () => undefined),
    removeCachedAuthToken: b.api('identity', 'removeCachedAuthToken', () => undefined),
    onSignInChanged: b.event('identity.onSignInChanged'),
  };
}

/**
 * idle/goes-idle: the user is idle once their last input is at least the detection interval
 * (default 60 s) ago; onStateChanged fires on changes only, as Chrome remembers the last state.
 * Tests do nothing physical, so the last input is when the browser started, unless
 * replica.user.setIdleState says otherwise.
 */
export class IdleMonitor {
  lastInput: number;
  locked = false;
  interval = 60;
  reported: 'active' | 'idle' | 'locked' = 'active';
  constructor(private b: Browser) {
    this.lastInput = b.now;
    b.clockHooks.push(() => this.check());
  }
  state(thresholdSeconds: number): 'active' | 'idle' | 'locked' {
    if (this.locked) return 'locked';
    return this.b.now - this.lastInput >= thresholdSeconds * 1000 ? 'idle' : 'active';
  }
  check() {
    const s = this.state(this.interval);
    if (s === this.reported) return;
    this.reported = s;
    this.b.event('idle.onStateChanged').dispatch(s);
  }
  /** The user comes back, goes idle, or locks the screen. */
  set(state: 'active' | 'idle' | 'locked') {
    this.locked = state === 'locked';
    if (state === 'active') this.lastInput = this.b.now;
    if (state === 'idle') this.lastInput = Math.min(this.lastInput, this.b.now - this.interval * 1000);
    this.check();
  }
}

export function createIdleApi(b: Browser) {
  const m = (b.idle = new IdleMonitor(b));
  return {
    queryState: b.api('idle', 'queryState', (threshold: number) => m.state(threshold)),
    setDetectionInterval: b.api('idle', 'setDetectionInterval', (s: number) => {
      m.interval = s;
      m.check();
      return undefined;
    }),
    onStateChanged: b.event('idle.onStateChanged'),
  };
}

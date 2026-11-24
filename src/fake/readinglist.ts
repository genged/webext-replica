/**
 * chrome.readingList (readingList/basics). Entries are kept by URL and listed in URL-string
 * order. Adding an entry already read fires onEntryAdded (unread), then onEntryUpdated.
 * Marking read or unread bumps lastUpdateTime; a new title doesn't. An update that changes
 * nothing fires nothing.
 */
import type { Browser } from './browser.js';

export interface ReadingEntry {
  url: string;
  title: string;
  hasBeenRead: boolean;
  creationTime: number;
  lastUpdateTime: number;
}

const parse = (url: string) => {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error('URL is not valid.');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('URL is not supported.');
  return u.href;
};

export class ReadingList {
  readonly entries = new Map<string, ReadingEntry>();
  list(): ReadingEntry[] {
    return [...this.entries.values()].sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0)).map((e) => ({ ...e }));
  }
}

export function createReadingListApi(b: Browser) {
  const rl = (b.readingList = new ReadingList());
  const fire = (ev: string, e: ReadingEntry) => b.event(`readingList.${ev}`).dispatch({ ...e });
  const find = (url: string) => {
    const e = rl.entries.get(parse(url));
    if (!e) throw new Error('URL not found.');
    return e;
  };
  return {
    addEntry: b.api('readingList', 'addEntry', (o: { url: string; title: string; hasBeenRead: boolean }) => {
      const url = parse(o.url);
      if (rl.entries.has(url)) throw new Error('Duplicate URL.');
      const e: ReadingEntry = { url, title: o.title, hasBeenRead: false, creationTime: b.now, lastUpdateTime: b.now };
      rl.entries.set(url, e);
      fire('onEntryAdded', e);
      if (o.hasBeenRead) {
        e.hasBeenRead = true;
        fire('onEntryUpdated', e);
      }
      return undefined;
    }),
    query: b.api('readingList', 'query', (q: { url?: string; title?: string; hasBeenRead?: boolean }) => {
      // readingList/basics: a query URL must be valid and http(s), like an entry's.
      const url = q.url !== undefined ? parse(q.url) : undefined;
      return rl.list().filter((e) => (url === undefined || e.url === url) && (q.title === undefined || e.title === q.title) && (q.hasBeenRead === undefined || e.hasBeenRead === q.hasBeenRead));
    }),
    updateEntry: b.api('readingList', 'updateEntry', (o: { url: string; title?: string; hasBeenRead?: boolean }) => {
      // readingList/basics: this check comes before the URL's.
      if (o.title === undefined && o.hasBeenRead === undefined) throw new Error('At least one of `title` or `hasBeenRead` must be provided.');
      const e = find(o.url);
      let changed = false;
      if (o.title !== undefined && o.title !== e.title) (e.title = o.title), (changed = true);
      if (o.hasBeenRead !== undefined && o.hasBeenRead !== e.hasBeenRead) {
        e.hasBeenRead = o.hasBeenRead;
        e.lastUpdateTime = b.now;
        changed = true;
      }
      if (changed) fire('onEntryUpdated', e);
      return undefined;
    }),
    removeEntry: b.api('readingList', 'removeEntry', (o: { url: string }) => {
      const e = find(o.url);
      rl.entries.delete(e.url);
      fire('onEntryRemoved', e);
      return undefined;
    }),
    onEntryAdded: b.event('readingList.onEntryAdded'),
    onEntryRemoved: b.event('readingList.onEntryRemoved'),
    onEntryUpdated: b.event('readingList.onEntryUpdated'),
  };
}

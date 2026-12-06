/**
 * What a page's own script does to its tab, measured by cases/webNavigation/page-script:
 * history.pushState / replaceState, a fragment change, and window.open. The replica has no
 * page scripts, so tests trigger these through replica.inPage(tabId).
 */
import { BROWSER, type Browser, type TabState } from './browser.js';
import { defaultTitle } from './tabs.js';

const navDetails = (b: Browser, t: TabState) => ({
  documentId: t.documentId,
  documentLifecycle: 'active',
  frameId: 0,
  frameType: 'outermost_frame',
  parentFrameId: -1,
  processId: 1,
  tabId: t.id,
  timeStamp: b.now,
});

/** history.pushState / replaceState: same document, new URL. Only pushState retitles an untitled page. */
export function historyState(b: Browser, t: TabState, url: string, replace: boolean) {
  const untitled = t.title === defaultTitle(t.url); // a page without a <title> shows its URL
  t.url = new URL(url, t.url).href;
  if (!replace && untitled) t.title = defaultTitle(t.url);
  b.event('webNavigation.onHistoryStateUpdated').dispatch({ ...navDetails(b, t), transitionQualifiers: [], transitionType: 'link', url: t.url });
}

/** location.hash = …: a same-document navigation to a fragment. */
export function fragment(b: Browser, t: TabState, hash: string) {
  const untitled = t.title === defaultTitle(t.url) || t.title === defaultTitle(t.url.replace(/[?#].*$/, ''));
  const u = new URL(t.url);
  u.hash = hash;
  t.url = u.href;
  if (untitled || t.title.startsWith(new URL(t.url).host)) t.title = defaultTitle(t.url);
  b.event('webNavigation.onReferenceFragmentUpdated').dispatch({ ...navDetails(b, t), transitionQualifiers: [], transitionType: 'link', url: t.url });
}

/** window.open(url): a new foreground tab next to the opener, announced by onCreatedNavigationTarget. */
export async function openFromPage(b: Browser, t: TabState, url: string) {
  const w = b.windows.get(t.windowId)!;
  const tab = await b.runIn(BROWSER, () =>
    (b.chrome as typeof chrome).tabs.create({ windowId: t.windowId, index: w.tabs.indexOf(t.id) + 1, url, active: true, openerTabId: t.id }),
  );
  b.event('webNavigation.onCreatedNavigationTarget').dispatch({ sourceFrameId: 0, sourceProcessId: 1, sourceTabId: t.id, tabId: tab.id, timeStamp: b.now, url: new URL(url, t.url).href });
  return tab;
}

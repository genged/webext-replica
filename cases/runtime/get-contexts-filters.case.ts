import { defineCase } from '../../harness/case.js';

/**
 * runtime.getContexts filters: with the worker, an extension page in a tab and an offscreen
 * document open, each filter matching, not matching, empty and combined. Then with a side
 * panel and a popup open as well.
 *
 * Chrome lists frame contexts in an order that changes from run to run (measured while writing
 * this case: TAB and OFFSCREEN_DOCUMENT swapped between runs in one Chrome). So the calls are
 * quiet, and each is recorded as its filter and the types it returned, sorted.
 */
export default defineCase('runtime/get-contexts-filters', async (chrome, t) => {
  const c = chrome as any;
  const tab = await t.openPage();
  const origin = `chrome-extension://${chrome.runtime.id}`;
  const url = (path: string) => `${origin}/${path}`;
  const pageUrl = url('page.html');
  const offscreenUrl = url('page.html?offscreen=1#frag');
  await chrome.offscreen.createDocument({ url: 'page.html?offscreen=1#frag', reasons: ['DOM_PARSER' as any], justification: 'test' });
  await t.wait(300);

  const byType = (xs: any[]) => [...xs].sort((x, y) => String(x.contextType).localeCompare(String(y.contextType)));
  const list = async (label: string) => {
    const all = byType(await t.quiet(() => chrome.runtime.getContexts({})));
    t.record(label, all);
    return all;
  };
  const all = await list('contexts');
  const of = (type: string) => all.find((x) => x.contextType === type) ?? {};
  const [worker, page, offscreen] = [of('BACKGROUND'), of('TAB'), of('OFFSCREEN_DOCUMENT')];

  // IDs are different in every run: the recording names them instead.
  const names = new Map<unknown, string>([
    [tab.id, '$pageTab'],
    [tab.windowId, '$pageWindow'],
    [worker.contextId, '$workerContext'],
    [page.contextId, '$pageContext'],
    [offscreen.contextId, '$offscreenContext'],
    [page.documentId, '$pageDocument'],
    [offscreen.documentId, '$offscreenDocument'],
    [tab.id! + 1000, '$noTab'],
    [tab.windowId + 1000, '$noWindow'],
    [origin.toUpperCase(), '$origin in capitals'],
    [String(page.contextId).toUpperCase(), '$pageContext in capitals'],
    [String(page.documentId).toLowerCase(), '$pageDocument in small letters'],
  ]);
  const named = (filter: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(filter).map(([k, v]) => [k, Array.isArray(v) ? v.map((x) => names.get(x) ?? x) : v]));
  const ask = async (filter: Record<string, unknown>) => {
    const found = await t.quiet(() => c.runtime.getContexts(filter) as Promise<any[]>);
    t.record('getContexts', { filter: named(filter), found: found.map((x) => x.contextType).sort() });
  };

  await ask({});
  for (const contextTypes of [['BACKGROUND'], ['TAB'], ['OFFSCREEN_DOCUMENT'], ['POPUP'], ['SIDE_PANEL'], ['DEVELOPER_TOOLS'], ['TAB', 'OFFSCREEN_DOCUMENT'], ['TAB', 'TAB'], []]) await ask({ contextTypes });
  for (const contextIds of [[worker.contextId], [page.contextId], [offscreen.contextId], [page.contextId, 'nope'], [String(page.contextId).toUpperCase()], ['00000000-0000-4000-8000-000000000000'], ['nope'], []]) await ask({ contextIds });
  for (const documentIds of [[page.documentId], [offscreen.documentId], [page.documentId, offscreen.documentId], [String(page.documentId).toLowerCase()], ['0123456789ABCDEF0123456789ABCDEF'], ['nope'], []]) await ask({ documentIds });
  for (const documentOrigins of [[origin], [origin + '/'], [origin.toUpperCase()], ['https://example.test'], ['nope'], []]) await ask({ documentOrigins });
  for (const documentUrls of [
    [pageUrl],
    [offscreenUrl],
    [pageUrl, offscreenUrl],
    [pageUrl + '?offscreen=1'], // the offscreen document's URL without its fragment
    [pageUrl + '#frag'], // the page's URL with a fragment it doesn't have
    [pageUrl + '?'],
    [url('other.html')],
    [origin + '/*'], // not a match pattern
    ['page.html'], // not relative to the extension
    ['/page.html'],
    [],
  ]) await ask({ documentUrls });
  for (const frameIds of [[0], [-1], [0, -1], [7], []]) await ask({ frameIds });
  for (const incognito of [false, true, null]) await ask({ incognito }); // null is the same as leaving it out
  for (const tabIds of [[tab.id], [-1], [tab.id, -1], [tab.id! + 1000], []]) await ask({ tabIds });
  for (const windowIds of [[tab.windowId], [-1], [tab.windowId, -1], [tab.windowId + 1000], []]) await ask({ windowIds });

  // Several fields: a context has to match all of them.
  await ask({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [offscreenUrl] }); // "is my offscreen document open?"
  await ask({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [pageUrl] }); // open, but as another URL
  await ask({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [url('other.html')] });
  await ask({ contextTypes: ['TAB'], documentUrls: [pageUrl, offscreenUrl] });
  await ask({ contextTypes: ['BACKGROUND'], documentOrigins: [origin] });
  await ask({ contextTypes: ['BACKGROUND', 'TAB'], frameIds: [-1] });
  await ask({ tabIds: [tab.id], frameIds: [-1] });
  await ask({ tabIds: [-1], windowIds: [-1], frameIds: [0] });
  await ask({ tabIds: [tab.id], windowIds: [-1] });
  await ask({ documentIds: [page.documentId], contextIds: [offscreen.contextId] });
  await ask({ documentIds: [page.documentId], contextIds: [page.contextId], documentOrigins: [origin], documentUrls: [pageUrl], frameIds: [0], incognito: false, tabIds: [tab.id], windowIds: [tab.windowId], contextTypes: ['TAB'] });
  await ask({ documentIds: [page.documentId], contextIds: [page.contextId], documentOrigins: [origin], documentUrls: [pageUrl], frameIds: [0], incognito: true, tabIds: [tab.id], windowIds: [tab.windowId], contextTypes: ['TAB'] });
  await ask({ incognito: false, contextTypes: [] });

  // Calls the trace can hold: nothing matches, or the arguments are refused.
  await chrome.runtime.getContexts({ documentUrls: [url('other.html')] });
  await t.attempt(() => c.runtime.getContexts());
  await t.attempt(() => c.runtime.getContexts({ contextTypes: ['NOPE'] }));
  await t.attempt(() => c.runtime.getContexts({ tabIds: ['1'] }));
  await t.attempt(() => c.runtime.getContexts({ documentUrls: 'page.html' }));
  await t.attempt(() => c.runtime.getContexts({ urls: [] }));

  // A side panel, opened by a real click on a page that closes afterwards. Closed, then opened
  // again: it is a new document. Then a popup (after the clicks: it closes when it loses focus).
  const openPanel = { op: 'gesture', call: 'sidePanel.open', args: [{ windowId: tab.windowId }] } as const;
  t.record('sidePanel.open', await t.host({ ...openPanel, args: [...openPanel.args] }));
  await t.wait(500);
  await list('contexts with a side panel');
  await c.sidePanel.close({ windowId: tab.windowId });
  await t.wait(500);
  await ask({ contextTypes: ['SIDE_PANEL'] });
  t.record('sidePanel.open', await t.host({ ...openPanel, args: [...openPanel.args] }));
  await t.wait(500);
  await chrome.action.setPopup({ popup: 'options.html' });
  await chrome.action.openPopup();
  await t.wait(500);
  const more = await list('contexts with a side panel and a popup');
  const panel = more.find((x) => x.contextType === 'SIDE_PANEL') ?? {};
  const popup = more.find((x) => x.contextType === 'POPUP') ?? {};
  names.set(panel.contextId, '$panelContext').set(panel.documentId, '$panelDocument').set(popup.contextId, '$popupContext').set(popup.documentId, '$popupDocument');
  for (const contextTypes of [['SIDE_PANEL'], ['POPUP'], ['SIDE_PANEL', 'POPUP', 'DEVELOPER_TOOLS']]) await ask({ contextTypes });
  await ask({ windowIds: [tab.windowId] });
  await ask({ windowIds: [-1] });
  await ask({ tabIds: [-1], frameIds: [0] });
  await ask({ documentUrls: [url('panel.html'), url('options.html')] });
  await ask({ documentIds: [panel.documentId, popup.documentId] });
  await ask({ contextIds: [panel.contextId] });
  await ask({ contextIds: [popup.contextId], contextTypes: ['SIDE_PANEL'] });
  await ask({ documentOrigins: [origin] });

  await chrome.offscreen.closeDocument();
  await ask({});
  await ask({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [offscreenUrl] });
  await chrome.action.setPopup({ popup: '' }); // the open popup stays
  await ask({});
  // Closing the window closes its side panel and popup, and the page in its tab.
  await t.quiet(() => chrome.windows.remove(tab.windowId));
  await t.wait(500);
  await ask({});
}, {
  coversOptions: {
    'runtime.getContexts': [
      'filter.contextIds', 'filter.contextTypes', 'filter.documentIds', 'filter.documentOrigins', 'filter.documentUrls', 'filter.frameIds', 'filter.incognito', 'filter.tabIds', 'filter.windowIds',
      'filter.contextTypes[]=BACKGROUND', 'filter.contextTypes[]=DEVELOPER_TOOLS', 'filter.contextTypes[]=OFFSCREEN_DOCUMENT', 'filter.contextTypes[]=POPUP', 'filter.contextTypes[]=SIDE_PANEL', 'filter.contextTypes[]=TAB',
    ],
  },
});

import { defineCase } from '../../harness/case.js';

/** webNavigation events a page's own script causes: pushState, replaceState, a fragment, window.open. */
export default defineCase('webNavigation/page-script', async (chrome, t) => {
  const win = await t.createWindow({ host: 'spa.test' });
  const tabId = win.tabs![0].id!;
  const wn = chrome.webNavigation;
  for (const ev of [wn.onHistoryStateUpdated, wn.onReferenceFragmentUpdated, wn.onCreatedNavigationTarget, wn.onBeforeNavigate, wn.onCommitted, wn.onCompleted]) t.listen(ev);
  await t.host({ op: 'pageScript', tabId, action: 'pushState', url: '/two' });
  await chrome.tabs.get(tabId);
  await t.host({ op: 'pageScript', tabId, action: 'replaceState', url: '/three' });
  await chrome.tabs.get(tabId);
  await t.host({ op: 'pageScript', tabId, action: 'hash', url: 'part' });
  await chrome.tabs.get(tabId);
  await t.host({ op: 'pageScript', tabId, action: 'open', url: t.url('opened.test') });
  await t.wait(800);
  await t.quiet(async () => {
    for (const x of await chrome.tabs.query({ windowId: win.id })) if (x.id !== tabId) await chrome.tabs.remove(x.id!);
  });
}, { ordering: { perTab: [] } });

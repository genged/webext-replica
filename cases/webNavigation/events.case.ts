import { defineCase } from '../../harness/case.js';

/** The webNavigation events for a page load, a navigation, a reload and a failed load. */
export default defineCase('webNavigation/events', async (chrome, t) => {
  const win = await t.createWindow();
  for (const ev of [chrome.webNavigation.onBeforeNavigate, chrome.webNavigation.onCommitted, chrome.webNavigation.onDOMContentLoaded, chrome.webNavigation.onCompleted, chrome.webNavigation.onErrorOccurred, chrome.webNavigation.onCreatedNavigationTarget]) t.listen(ev);
  const tab = await chrome.tabs.create({ windowId: win.id, url: t.url('nav.test'), active: false });
  await t.waitForLoad(tab.id!);
  await chrome.tabs.update(tab.id!, { url: t.url('nav.test', '/two') });
  await t.waitForLoad(tab.id!);
  await chrome.tabs.reload(tab.id!);
  await t.waitForLoad(tab.id!);
  await chrome.webNavigation.getFrame({ tabId: tab.id!, frameId: 0 });
  await chrome.webNavigation.getAllFrames({ tabId: tab.id! });
  await t.attempt(() => chrome.webNavigation.getFrame({ tabId: 987654321, frameId: 0 }));
  await chrome.webNavigation.getFrame({ tabId: tab.id!, frameId: 876543210 });
  await chrome.tabs.update(tab.id!, { url: t.url('fail.test') });
  await t.wait(1500);
  await chrome.tabs.get(tab.id!);
}, { ordering: { perTab: [] } });

import { defineCase } from '../../harness/case.js';

/** The onUpdated sequence for a page load, a navigation, and a reload. */
export default defineCase('tabs/on-updated-load', async (chrome, t) => {
  const win = await t.createWindow();
  t.listen(chrome.tabs.onUpdated);
  const tab = await chrome.tabs.create({ windowId: win.id, url: t.url('load.test'), active: false });
  await t.waitForLoad(tab.id!);
  await chrome.tabs.update(tab.id!, { url: t.url('load.test', '/two?q=1#h') });
  await t.waitForLoad(tab.id!);
  await chrome.tabs.get(tab.id!);
  await chrome.tabs.reload(tab.id!);
  await t.waitForLoad(tab.id!);
  await chrome.tabs.update(tab.id!, { pinned: true });
  await chrome.tabs.update(tab.id!, { muted: true });
  await chrome.tabs.update(tab.id!, { autoDiscardable: false });
});

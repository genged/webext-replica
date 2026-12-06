import { defineCase } from '../../harness/case.js';

/** tabs.reload with reloadProperties: bypassCache, and the tab it reloads without a tabId. */
export default defineCase('tabs/reload-bypass', async (chrome, t) => {
  const win = await t.createWindow({ host: 'a.test' });
  const tabId = win.tabs![0].id!;
  t.listen(chrome.tabs.onUpdated);
  await chrome.tabs.reload(tabId, { bypassCache: true });
  await t.waitForLoad(tabId);
  await chrome.tabs.reload(tabId, { bypassCache: false });
  await t.waitForLoad(tabId);
  await chrome.tabs.reload(tabId, {});
  await t.waitForLoad(tabId);
  await chrome.tabs.reload({ bypassCache: true });
  await t.waitForLoad(tabId);
});

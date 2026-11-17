import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/create-opener', async (chrome, t) => {
  const win = await t.createWindow();
  const [a, b] = await t.createTabs(win.id!, 2);
  await chrome.tabs.create({ windowId: win.id, url: t.url('child.test'), openerTabId: a.id, active: false });
  await chrome.tabs.query({ windowId: win.id });
  await chrome.tabs.create({ windowId: win.id, url: t.url('child2.test'), openerTabId: b.id, active: false, index: 0 });
  await chrome.tabs.query({ windowId: win.id });
});

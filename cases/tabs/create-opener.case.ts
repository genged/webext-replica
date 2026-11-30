import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/create-opener', async (chrome, t) => {
  const win = await t.createWindow();
  const [a, b] = await t.createTabs(win.id!, 2);
  // On a busy machine a new tab can still be loading once events have settled.
  const child = await chrome.tabs.create({ windowId: win.id, url: t.url('child.test'), openerTabId: a.id, active: false });
  await t.waitForLoad(child.id!);
  await chrome.tabs.query({ windowId: win.id });
  const child2 = await chrome.tabs.create({ windowId: win.id, url: t.url('child2.test'), openerTabId: b.id, active: false, index: 0 });
  await t.waitForLoad(child2.id!);
  await chrome.tabs.query({ windowId: win.id });
});

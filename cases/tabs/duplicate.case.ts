import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/duplicate', async (chrome, t) => {
  const win = await t.createWindow();
  const [a] = await t.createTabs(win.id!, 2);
  t.listen(chrome.tabs.onCreated);
  t.listen(chrome.tabs.onActivated);
  await chrome.tabs.duplicate(a.id!);
  await t.settle();
  await chrome.tabs.query({ windowId: win.id });
});

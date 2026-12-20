import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/duplicate', async (chrome, t) => {
  const win = await t.createWindow();
  const [a] = await t.createTabs(win.id!, 2);
  t.listen(chrome.tabs.onCreated);
  t.listen(chrome.tabs.onActivated);
  const dup = await chrome.tabs.duplicate(a.id!);
  // The copy can still be loading after settle(): the query below saw it 'loading' in 1 of 3
  // runs on #48's CI (run 49894519872). Wait for its load so the query sees it complete.
  await t.waitForLoad(dup!.id!);
  await chrome.tabs.query({ windowId: win.id });
});

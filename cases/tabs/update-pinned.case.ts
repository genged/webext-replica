import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/update-pinned', async (chrome, t) => {
  const win = await t.createWindow();
  const [, , c] = await t.createTabs(win.id!, 3);
  t.listen(chrome.tabs.onMoved);
  await chrome.tabs.update(c.id!, { pinned: true });
  await chrome.tabs.query({ windowId: win.id });
  await chrome.tabs.move(c.id!, { index: -1 });
  await chrome.tabs.query({ windowId: win.id, pinned: true });
  await chrome.tabs.update(c.id!, { pinned: false });
  await chrome.tabs.query({ windowId: win.id });
});

import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/move-reindexes', async (chrome, t) => {
  const win = await t.createWindow();
  const [a] = await t.createTabs(win.id!, 3);
  t.listen(chrome.tabs.onMoved);
  t.listen(chrome.tabs.onActivated);
  await chrome.tabs.move(a.id!, { index: -1 });
  await chrome.tabs.query({ windowId: win.id });
});

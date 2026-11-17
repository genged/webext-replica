import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/move-multiple', async (chrome, t) => {
  const win = await t.createWindow();
  const [, b, , d] = await t.createTabs(win.id!, 4);
  t.listen(chrome.tabs.onMoved);
  await chrome.tabs.move([d.id!, b.id!], { index: 0 });
  await chrome.tabs.query({ windowId: win.id });
  await chrome.tabs.move(b.id!, { index: 99 });
  await chrome.tabs.query({ windowId: win.id });
});

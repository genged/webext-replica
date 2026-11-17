import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/remove-reindexes', async (chrome, t) => {
  const win = await t.createWindow();
  const [, b, c] = await t.createTabs(win.id!, 4);
  t.listen(chrome.tabs.onRemoved);
  t.listen(chrome.tabs.onMoved);
  t.listen(chrome.tabs.onActivated);
  await chrome.tabs.remove(b.id!);
  await chrome.tabs.query({ windowId: win.id });
  await chrome.tabs.remove([c.id!]);
  await chrome.tabs.query({ windowId: win.id });
  await t.attempt(() => chrome.tabs.remove(b.id!));
});

import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/remove-last-closes-window', async (chrome, t) => {
  const win = await t.createWindow();
  t.listen(chrome.tabs.onRemoved);
  t.listen(chrome.windows.onRemoved);
  await chrome.tabs.remove(win.tabs![0].id!);
  await t.attempt(() => chrome.windows.get(win.id!));
});

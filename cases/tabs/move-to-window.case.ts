import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/move-to-window', async (chrome, t) => {
  const w1 = await t.createWindow();
  const w2 = await t.createWindow();
  const [a] = await t.createTabs(w1.id!, 2);
  t.listen(chrome.tabs.onDetached);
  t.listen(chrome.tabs.onAttached);
  t.listen(chrome.tabs.onMoved);
  t.listen(chrome.tabs.onActivated);
  await chrome.tabs.move(a.id!, { windowId: w2.id!, index: 0 });
  await chrome.tabs.query({ windowId: w1.id });
  await chrome.tabs.query({ windowId: w2.id });
});

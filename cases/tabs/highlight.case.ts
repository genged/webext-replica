import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/highlight', async (chrome, t) => {
  const win = await t.createWindow();
  await t.createTabs(win.id!, 3);
  t.listen(chrome.tabs.onHighlighted);
  t.listen(chrome.tabs.onActivated);
  await chrome.tabs.highlight({ windowId: win.id, tabs: [2, 0] });
  await chrome.tabs.query({ windowId: win.id, highlighted: true });
  await chrome.tabs.highlight({ windowId: win.id, tabs: 3 });
  await t.attempt(() => chrome.tabs.highlight({ windowId: win.id, tabs: [7] }));
});

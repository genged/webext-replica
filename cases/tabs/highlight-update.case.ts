import { defineCase } from '../../harness/case.js';

/** tabs.update with highlighted, and activating inside a multi-selection. */
export default defineCase('tabs/highlight-update', async (chrome, t) => {
  const win = await t.createWindow();
  const [a, b, c] = await t.createTabs(win.id!, 3);
  t.listen(chrome.tabs.onHighlighted);
  t.listen(chrome.tabs.onActivated);
  await chrome.tabs.update(a.id!, { highlighted: true });
  await chrome.tabs.query({ windowId: win.id, highlighted: true });
  await chrome.tabs.update(b.id!, { highlighted: true });
  await chrome.tabs.query({ windowId: win.id, highlighted: true });
  await chrome.tabs.update(a.id!, { highlighted: false });
  await chrome.tabs.query({ windowId: win.id, highlighted: true });
  await chrome.tabs.highlight({ windowId: win.id, tabs: [1, 2, 3] });
  await chrome.tabs.update(c.id!, { active: true });
  await chrome.tabs.query({ windowId: win.id, highlighted: true });
});

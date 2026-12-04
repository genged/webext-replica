import { defineCase } from '../../harness/case.js';

/** tabGroups.query filters: shared, collapsed and color. */
export default defineCase('tabGroups/query-shared', async (chrome, t) => {
  const win = await t.createWindow();
  const [a, b] = await t.createTabs(win.id!, 2);
  const g1 = await chrome.tabs.group({ tabIds: [a.id!] });
  const g2 = await chrome.tabs.group({ tabIds: [b.id!] });
  await chrome.tabGroups.update(g1, { title: 'one', collapsed: true });
  await chrome.tabGroups.update(g2, { title: 'two', color: 'cyan' as any });
  await chrome.tabGroups.query({ shared: false });
  await chrome.tabGroups.query({ shared: true });
  await chrome.tabGroups.query({ shared: false, windowId: win.id });
  await chrome.tabGroups.query({ shared: true, title: 'one' });
  await chrome.tabGroups.query({ collapsed: true });
  await chrome.tabGroups.query({ collapsed: false });
  await chrome.tabGroups.query({ color: 'cyan' as any });
  await chrome.tabGroups.query({ color: 'grey' as any });
  await chrome.tabGroups.query({ color: 'pink' as any });
});

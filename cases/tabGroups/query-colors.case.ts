import { defineCase } from '../../harness/case.js';

/**
 * tabGroups.query's color filter for every color, alone and with other filters, a color no
 * group has, a color that isn't one, and title patterns.
 */
export default defineCase('tabGroups/query-colors', async (chrome, t) => {
  const win = await t.createWindow();
  const colors = ['blue', 'green', 'orange', 'purple', 'red', 'yellow'];
  const tabs = await t.createTabs(win.id!, colors.length + 1);
  const groups: number[] = [];
  for (const [i, color] of colors.entries()) {
    const g = await chrome.tabs.group({ tabIds: [tabs[i].id!] });
    await chrome.tabGroups.update(g, { color: color as any, title: `g-${color}` });
    groups.push(g);
  }
  // A second red group, collapsed.
  const extra = await chrome.tabs.group({ tabIds: [tabs[colors.length].id!] });
  await chrome.tabGroups.update(extra, { color: 'red' as any, title: 'other', collapsed: true });

  for (const color of colors) await chrome.tabGroups.query({ color: color as any });
  await chrome.tabGroups.query({ color: 'red' as any, collapsed: true });
  await chrome.tabGroups.query({ color: 'red' as any, title: 'g-red' });
  await chrome.tabGroups.query({ color: 'blue' as any, windowId: win.id });
  await chrome.tabGroups.query({ color: 'blue' as any, windowId: win.id! + 1000 });
  // No group is grey or cyan here.
  await chrome.tabGroups.query({ color: 'cyan' as any, windowId: win.id });
  // Not a color: argument validation throws before a promise exists.
  for (const color of ['black', 'Blue']) {
    try {
      await chrome.tabGroups.query({ color: color as any });
    } catch {}
  }
  // Title patterns, as tabs.query's title takes them.
  await chrome.tabGroups.query({ title: 'g-*' });
  await chrome.tabGroups.query({ title: 'g-re?' });
  await chrome.tabGroups.query({ title: 'G-RED' });
});

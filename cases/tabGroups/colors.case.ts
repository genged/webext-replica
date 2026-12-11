import { defineCase } from '../../harness/case.js';

/**
 * The color a new group gets: made one after another in a window until every color is in
 * use and past it, then again after a group goes away and after a color is changed, and in a
 * second window.
 */
export default defineCase('tabGroups/colors', async (chrome, t) => {
  const win = await t.createWindow();
  const tabs = await t.createTabs(win.id!, 12);
  const groups: number[] = [];
  for (const tab of tabs.slice(0, 10)) groups.push(await chrome.tabs.group({ tabIds: [tab.id!], createProperties: { windowId: win.id } }));
  await chrome.tabGroups.query({ windowId: win.id });
  // A color no group uses any more, and one that was changed away.
  await chrome.tabs.ungroup(tabs[2].id!);
  await chrome.tabGroups.update(groups[4], { color: 'blue' as any });
  await chrome.tabs.group({ tabIds: [tabs[10].id!], createProperties: { windowId: win.id } });
  await chrome.tabs.group({ tabIds: [tabs[11].id!], createProperties: { windowId: win.id } });
  await chrome.tabGroups.query({ windowId: win.id });
  // Another window has its own colors.
  const win2 = await t.createWindow({ host: 'two.test' });
  const [x, y] = await t.createTabs(win2.id!, 2);
  await chrome.tabs.group({ tabIds: [x.id!], createProperties: { windowId: win2.id } });
  await chrome.tabs.group({ tabIds: [y.id!], createProperties: { windowId: win2.id } });
  await chrome.tabGroups.query({ windowId: win2.id });
});

import { defineCase } from '../../harness/case.js';

/**
 * tabGroups.update with every color, with onUpdated listening: each color in turn, the color
 * the group already has, a color another group in the window uses, an empty update, an
 * unknown color, and an update that changes nothing but the color of a collapsed group.
 */
export default defineCase('tabGroups/update-colors', async (chrome, t) => {
  const win = await t.createWindow();
  const [a, b] = await t.createTabs(win.id!, 2);
  const g = await chrome.tabs.group({ tabIds: [a.id!], createProperties: { windowId: win.id } });
  const g2 = await chrome.tabs.group({ tabIds: [b.id!], createProperties: { windowId: win.id } });
  t.listen(chrome.tabGroups.onUpdated);
  for (const color of ['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange']) {
    await chrome.tabGroups.update(g, { color: color as any });
  }
  // The color it already has.
  await chrome.tabGroups.update(g, { color: 'orange' as any });
  // The color the other group has.
  const other = await chrome.tabGroups.get(g2);
  await chrome.tabGroups.update(g, { color: other.color });
  await chrome.tabGroups.query({ windowId: win.id });
  // Nothing at all.
  await chrome.tabGroups.update(g, {});
  // Colors that don't exist.
  await t.attempt(() => chrome.tabGroups.update(g, { color: 'black' as any }));
  await t.attempt(() => chrome.tabGroups.update(g, { color: 'Blue' as any }));
  await t.attempt(() => chrome.tabGroups.update(g, { color: '' as any }));
  // A collapsed group changes color and stays collapsed.
  await chrome.tabGroups.update(g2, { collapsed: true });
  await chrome.tabGroups.update(g2, { color: 'yellow' as any });
  await chrome.tabGroups.get(g2);
});

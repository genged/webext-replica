import { defineCase } from '../../harness/case.js';

/** tabs.group/ungroup and chrome.tabGroups, with every group and tab-strip event. */
export default defineCase('tabGroups/basics', async (chrome, t) => {
  const win = await t.createWindow();
  const [a, b, c, d] = await t.createTabs(win.id!, 4);
  for (const ev of [chrome.tabGroups.onCreated, chrome.tabGroups.onUpdated, chrome.tabGroups.onMoved, chrome.tabGroups.onRemoved, chrome.tabs.onMoved, chrome.tabs.onUpdated]) t.listen(ev);
  const g = await chrome.tabs.group({ tabIds: [b.id!, d.id!] });
  await chrome.tabs.query({ windowId: win.id });
  await chrome.tabGroups.get(g);
  await chrome.tabGroups.update(g, { title: 'Work', color: 'blue' as any, collapsed: true });
  await chrome.tabGroups.query({ windowId: win.id });
  await chrome.tabGroups.query({ title: 'Work' });
  await chrome.tabs.group({ tabIds: a.id!, groupId: g });
  const g2 = await chrome.tabs.group({ tabIds: [c.id!] });
  await chrome.tabGroups.move(g2, { index: 0 });
  await chrome.tabs.query({ windowId: win.id });
  await chrome.tabs.ungroup([a.id!]);
  await chrome.tabs.ungroup(c.id!); // the last tab of g2: the group goes away
  await t.attempt(() => chrome.tabGroups.get(g2));
  await t.attempt(() => chrome.tabGroups.update(987654321, { title: 'x' }));
  await t.attempt(() => chrome.tabs.group({ tabIds: [987654321] }));
  await t.attempt(() => chrome.tabs.group({ tabIds: [] as any }));
  await chrome.tabs.update(b.id!, { pinned: true }); // pinned tabs leave their group
  await chrome.tabs.query({ windowId: win.id });
  await chrome.tabGroups.query({ windowId: win.id });
}, { covers: ['tabGroups.onCreated', 'tabGroups.onRemoved'], ordering: { perTab: ['tabs.onUpdated'] } });

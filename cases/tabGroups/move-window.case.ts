import { defineCase } from '../../harness/case.js';

/** tabGroups.move with windowId: to another normal window, to a popup, to a missing window. */
export default defineCase('tabGroups/move-window', async (chrome, t) => {
  const w1 = await t.createWindow({ host: 'one.test' });
  const [a, b, c] = await t.createTabs(w1.id!, 3);
  const w2 = await t.createWindow({ host: 'two.test' });
  await t.createTabs(w2.id!, 2);
  const popup = await t.quiet(async () => (await chrome.windows.create({ url: t.url('popup.test'), type: 'popup', focused: false }))!);
  await t.waitForLoad(popup.tabs![0].id!);
  const g = await chrome.tabs.group({ tabIds: [a.id!, b.id!], createProperties: { windowId: w1.id } });
  await chrome.tabGroups.update(g, { title: 'Moved', color: 'red' as any });
  for (const ev of [
    chrome.tabGroups.onCreated,
    chrome.tabGroups.onUpdated,
    chrome.tabGroups.onMoved,
    chrome.tabGroups.onRemoved,
    chrome.tabs.onMoved,
    chrome.tabs.onDetached,
    chrome.tabs.onAttached,
    chrome.tabs.onUpdated,
    chrome.tabs.onActivated,
    chrome.tabs.onHighlighted,
    chrome.windows.onFocusChanged,
    chrome.windows.onRemoved,
  ]) t.listen(ev);
  await t.attempt(() => chrome.tabGroups.move(g, { index: 0, windowId: 987654321 }));
  await t.attempt(() => chrome.tabGroups.move(g, { index: 0, windowId: popup.id! }));
  await t.attempt(() => chrome.tabGroups.move(g, { index: 1, windowId: w1.id! })); // its own window
  await chrome.tabs.query({ windowId: w1.id });
  await t.attempt(() => chrome.tabGroups.move(g, { index: 1, windowId: w2.id! }));
  await chrome.tabs.query({ windowId: w1.id });
  await chrome.tabs.query({ windowId: w2.id });
  await chrome.tabGroups.query({});
  await t.attempt(() => chrome.tabGroups.move(g, { index: -1, windowId: w1.id! }));
  await chrome.tabs.query({ windowId: w1.id });
  await chrome.tabs.query({ windowId: w2.id });
  await t.attempt(() => chrome.tabGroups.move(g, { index: 99, windowId: w2.id! }));
  await chrome.tabs.query({ windowId: w2.id });
  // A group that holds its window's active tab.
  await chrome.tabs.update(a.id!, { active: true });
  await t.attempt(() => chrome.tabGroups.move(g, { index: 0, windowId: w1.id! }));
  await chrome.tabs.query({ windowId: w1.id });
  await chrome.tabs.query({ windowId: w2.id });
  await chrome.tabGroups.query({});
  void c;
});

import { defineCase } from '../../harness/case.js';

/** tabs.group: which window a new group is made in, and createProperties.windowId. */
export default defineCase('tabs/group-window', async (chrome, t) => {
  const w1 = await t.createWindow({ host: 'one.test' });
  const [a, b, c] = await t.createTabs(w1.id!, 3);
  const w2 = await t.createWindow({ host: 'two.test' }); // the current window
  const popup = await t.quiet(async () => (await chrome.windows.create({ url: t.url('popup.test'), type: 'popup', focused: false }))!);
  await t.waitForLoad(popup.tabs![0].id!);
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
  ]) t.listen(ev);
  await t.attempt(() => chrome.tabs.group({ tabIds: [a.id!], createProperties: { windowId: 987654321 } }));
  await t.attempt(() => chrome.tabs.group({ tabIds: [a.id!], createProperties: { windowId: popup.id } }));
  await t.attempt(() => chrome.tabs.group({ tabIds: [a.id!], createProperties: {} }));
  await chrome.tabs.query({ windowId: w1.id });
  await chrome.tabs.query({ windowId: w2.id });
  // The tabs' own window, named.
  await t.attempt(() => chrome.tabs.group({ tabIds: [b.id!], createProperties: { windowId: w1.id } }));
  // No createProperties: the group is made in the current window, and the tabs move there.
  await t.attempt(() => chrome.tabs.group({ tabIds: [c.id!] }));
  await chrome.tabs.query({ windowId: w1.id });
  await chrome.tabs.query({ windowId: w2.id });
  await chrome.tabGroups.query({});
  // An existing group in another window: the tab moves to the group.
  const g = (await chrome.tabGroups.query({ windowId: w2.id }))[0].id;
  await t.attempt(() => chrome.tabs.group({ tabIds: [w1.tabs![0].id!], groupId: g }));
  await chrome.tabs.query({ windowId: w1.id });
  await chrome.tabs.query({ windowId: w2.id });
});

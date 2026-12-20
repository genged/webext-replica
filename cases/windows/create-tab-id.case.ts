import { defineCase } from '../../harness/case.js';

/** windows.create with tabId: the tab moves into the new window. With a URL, a type, a pinned tab, the last tab, errors. */
export default defineCase('windows/create-tab-id', async (chrome, t) => {
  const w1 = await t.createWindow();
  const [a, b, c, d] = await t.createTabs(w1.id!, 4);
  t.listen(chrome.windows.onCreated);
  t.listen(chrome.windows.onRemoved);
  t.listen(chrome.tabs.onDetached);
  t.listen(chrome.tabs.onAttached);
  t.listen(chrome.tabs.onActivated);
  t.listen(chrome.tabs.onHighlighted);
  t.listen(chrome.tabs.onUpdated);
  t.listen(chrome.tabs.onCreated);
  t.listen(chrome.tabs.onRemoved);
  // An inactive tab, then the active one.
  await chrome.windows.create({ tabId: a.id });
  await chrome.tabs.query({ windowId: w1.id });
  await chrome.windows.create({ tabId: d.id, focused: false });
  await chrome.tabs.query({ windowId: w1.id });
  // A URL beside the tab, a popup window, a pinned tab.
  let withUrl: chrome.windows.Window | undefined;
  await t.attempt(async () => {
    withUrl = await chrome.windows.create({ tabId: b.id, url: t.url('b.test') });
  });
  // The new b.test tab's load events must land on this create: wait for the load, not a fixed time.
  for (const tab of withUrl?.tabs ?? []) await t.waitForLoad(tab.id!);
  await t.attempt(() => chrome.windows.create({ tabId: b.id, type: 'popup' }));
  await t.wait(300);
  await chrome.tabs.update(c.id!, { pinned: true });
  await t.attempt(() => chrome.windows.create({ tabId: c.id }));
  await t.wait(300);
  await chrome.tabs.query({ windowId: w1.id });
  // The last tab of a window: that window closes.
  const w2 = await t.createWindow();
  const [only] = await chrome.tabs.query({ windowId: w2.id });
  await chrome.windows.create({ tabId: only.id, left: 10, top: 10, width: 500, height: 400 });
  await t.attempt(() => chrome.windows.get(w2.id!));
  // Errors.
  await t.attempt(() => chrome.windows.create({ tabId: 987654321 }));
  await t.attempt(() => chrome.windows.create({ tabId: -1 }));
});

import { defineCase } from '../../harness/case.js';

/** Pinning and unpinning with every relevant event listened, and a pinned region of two. */
export default defineCase('tabs/pin-events', async (chrome, t) => {
  const win = await t.createWindow();
  const [a, b, c] = await t.createTabs(win.id!, 3);
  t.listen(chrome.tabs.onMoved);
  t.listen(chrome.tabs.onUpdated);
  t.listen(chrome.tabs.onActivated);
  await chrome.tabs.update(c.id!, { pinned: true });
  await chrome.tabs.update(a.id!, { pinned: true });
  await chrome.tabs.move(b.id!, { index: 0 });
  await chrome.tabs.query({ windowId: win.id });
  await chrome.tabs.update(c.id!, { pinned: false });
  await chrome.tabs.query({ windowId: win.id });
  const p = await chrome.tabs.create({ windowId: win.id, url: t.url('p.test'), pinned: true, active: false, index: 3 });
  // Its load events must land on the create, not on the query below (the race in
  // tabs/create-split-with and tabs/duplicate, which were UNSTABLE on CI).
  await t.waitForLoad(p.id!);
  await chrome.tabs.query({ windowId: win.id });
});

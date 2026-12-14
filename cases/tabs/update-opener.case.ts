import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/update-opener', async (chrome, t) => {
  const win = await t.createWindow();
  const other = await t.createWindow();
  const [a, b, c] = await t.createTabs(win.id!, 3);
  t.listen(chrome.tabs.onUpdated);
  t.listen(chrome.tabs.onActivated);
  await chrome.tabs.update(b.id!, { openerTabId: a.id });
  await chrome.tabs.get(b.id!);
  // Replacing the opener, and a chain: c opened by b, b opened by a.
  await chrome.tabs.update(c.id!, { openerTabId: b.id });
  await chrome.tabs.update(c.id!, { openerTabId: a.id });
  await chrome.tabs.update(c.id!, { openerTabId: b.id });
  // A cycle: a opened by c, while c is opened by b and b by a.
  await t.attempt(() => chrome.tabs.update(a.id!, { openerTabId: c.id }));
  await chrome.tabs.query({ windowId: win.id });
  // Errors: itself, a tab of another window, no such tab, and what an error leaves behind.
  await t.attempt(() => chrome.tabs.update(b.id!, { openerTabId: b.id }));
  await t.attempt(() => chrome.tabs.update(b.id!, { openerTabId: other.tabs![0].id }));
  await t.attempt(() => chrome.tabs.update(b.id!, { openerTabId: 987654321 }));
  await t.attempt(() => chrome.tabs.update(b.id!, { openerTabId: -1 }));
  await t.attempt(() => chrome.tabs.update(b.id!, { openerTabId: other.tabs![0].id, pinned: true, active: true }));
  await t.attempt(() => (chrome.tabs.update as any)(b.id!, { openerTabId: 'nope' }));
  await chrome.tabs.query({ windowId: win.id });
  // The opener decides which tab is activated when the active tab closes.
  await chrome.tabs.update(c.id!, { active: true });
  await chrome.tabs.remove(c.id!);
  await chrome.tabs.query({ windowId: win.id });
  // Which of the other properties a call with a bad opener still applies.
  const bad = other.tabs![0].id;
  await t.attempt(() => chrome.tabs.update(b.id!, { openerTabId: bad, highlighted: true, muted: true, autoDiscardable: false }));
  await chrome.tabs.query({ windowId: win.id });
  await t.attempt(() => chrome.tabs.update(b.id!, { openerTabId: bad, url: t.url('next.test') }));
  await t.quiet(async () => {
    for (let i = 0; i < 100; i++) {
      const tab = await chrome.tabs.get(b.id!);
      if (tab.status === 'complete') break;
      await t.settle();
    }
  });
  await chrome.tabs.get(b.id!);
});

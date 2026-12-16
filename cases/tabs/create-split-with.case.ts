import { defineCase } from '../../harness/case.js';

/** tabs.create({ splitWithTabId }): a new tab in a split view with an existing one. */
export default defineCase('tabs/create-split-with', async (chrome, t) => {
  const create = (p: Record<string, unknown>) => chrome.tabs.create(p as chrome.tabs.CreateProperties);
  // A created tab's load ('loading', then 'complete') can finish after the next call starts, and
  // its events then land there: 'before.test's did in 1 of 3 runs on #48's CI (run 49824006290).
  // Waiting for the load keeps them on the create that caused them.
  const createLoaded = async (p: Record<string, unknown>) => {
    let id: number | undefined;
    await t.attempt(async () => {
      id = (await create(p)).id;
    });
    if (id !== undefined) await t.waitForLoad(id);
  };
  const w1 = await t.createWindow({ host: 'left.test' });
  const [a] = w1.tabs!;
  const [b, c] = await t.createTabs(w1.id!, 2);
  const w2 = await t.createWindow({ host: 'other.test' });
  const [o] = w2.tabs!;
  for (const ev of [chrome.tabs.onCreated, chrome.tabs.onUpdated, chrome.tabs.onActivated, chrome.tabs.onHighlighted, chrome.tabs.onMoved]) t.listen(ev);
  await t.attempt(() => create({ url: t.url('missing.test'), splitWithTabId: 987654321 }));
  // The tab to split with is in another window than the one asked for.
  await t.attempt(() => create({ windowId: w1.id, url: t.url('cross.test'), splitWithTabId: o.id }));
  await chrome.tabs.query({ windowId: w1.id });
  await chrome.tabs.query({ windowId: w2.id });
  // No windowId, and the tab to split with isn't in the focused window (w2).
  await t.attempt(() => create({ url: t.url('right.test'), splitWithTabId: a.id }));
  await chrome.tabs.query({ windowId: w1.id });
  await chrome.tabs.query({ windowId: w2.id });
  // With an inactive tab, and a new tab that isn't active.
  await createLoaded({ windowId: w1.id, url: t.url('quiet.test'), splitWithTabId: c.id, active: false });
  await chrome.tabs.query({ windowId: w1.id });
  // With the window's active tab.
  await createLoaded({ windowId: w1.id, url: t.url('third.test'), splitWithTabId: a.id });
  // With a tab that is already in a split view.
  await t.attempt(() => create({ windowId: w1.id, url: t.url('again.test'), splitWithTabId: a.id }));
  // An index away from the tab, then the tab's own index, then the one after it.
  await t.attempt(() => create({ windowId: w1.id, url: t.url('far.test'), splitWithTabId: b.id, index: 0 }));
  const at = (await t.quiet(() => chrome.tabs.get(b.id!))).index;
  await createLoaded({ windowId: w1.id, url: t.url('before.test'), splitWithTabId: b.id, index: at });
  await t.attempt(() => create({ windowId: w1.id, url: t.url('after.test'), splitWithTabId: b.id, index: at + 1 }));
  await chrome.tabs.query({ windowId: w1.id });
  // With a pinned tab.
  await chrome.tabs.update(o.id!, { pinned: true });
  await createLoaded({ windowId: w2.id, url: t.url('pin.test'), splitWithTabId: o.id });
  await chrome.tabs.query({ windowId: w2.id });
});

import { defineCase } from '../../harness/case.js';

/**
 * tabs.query by a tab's state: muted, audible, autoDiscardable, discarded, frozen, status
 * (loading and unloaded), groupId and splitViewId. Each query is limited to the case's window.
 */
export default defineCase('tabs/query-state', async (chrome, t) => {
  const c = chrome as any;
  const win = await t.createWindow({ host: 'a.test' });
  const [b, x, d, e] = await t.createTabs(win.id!, 4, { hosts: ['b.test', 'c.test', 'd.test', 'e.test'] });
  const sorted = (p: Promise<chrome.tabs.Tab[]>) => p.then((r) => r.map((tab) => tab.index).sort());
  const q = (info: chrome.tabs.QueryInfo) => sorted(chrome.tabs.query({ windowId: win.id, ...info }));

  await t.quiet(() => chrome.tabs.update(b.id!, { muted: true }));
  t.record('muted', await q({ muted: true }));
  t.record('not muted', await q({ muted: false }));
  // No page plays sound.
  t.record('audible', await q({ audible: true }));
  t.record('not audible', await q({ audible: false }));

  await t.quiet(() => chrome.tabs.update(x.id!, { autoDiscardable: false }));
  t.record('autoDiscardable', await q({ autoDiscardable: true }));
  t.record('not autoDiscardable', await q({ autoDiscardable: false }));

  await t.quiet(() => chrome.tabs.discard(d.id!));
  t.record('discarded', await q({ discarded: true }));
  t.record('not discarded', await q({ discarded: false }));
  t.record('unloaded', await q({ status: 'unloaded' }));
  t.record('frozen', await q({ frozen: true }));
  t.record('not frozen', await q({ frozen: false }));

  const group = await t.quiet(() => chrome.tabs.group({ tabIds: [e.id!] }));
  t.record('in group', await q({ groupId: group }));
  t.record('no group', await q({ groupId: -1 }));
  await t.attempt(() => chrome.tabs.query({ groupId: 987654321 }));

  // Split view: the window's first tab (the active one) and b.
  await t.quiet(() => c.tabs.createSplit([win.tabs![0].id, b.id]));
  const split = (await t.quiet(() => chrome.tabs.get(b.id!))) as any;
  t.record('in split', await q({ splitViewId: split.splitViewId } as any));
  t.record('no split', await q({ splitViewId: -1 } as any));
  await t.attempt(() => chrome.tabs.query({ splitViewId: 987654321 } as any));

  // A query sent right behind tabs.create, before the new tab's page can have loaded.
  const [created] = await Promise.all([
    chrome.tabs.create({ windowId: win.id, url: t.url('f.test'), active: false }),
    q({ status: 'loading' }).then((r) => t.record('loading', r)),
  ]);
  await t.waitForLoad(created.id!);
  t.record('loading after load', await q({ status: 'loading' }));
});

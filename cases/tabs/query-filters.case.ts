import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/query-filters', async (chrome, t) => {
  const win = await t.createWindow({ host: 'a.test' });
  const [x] = await t.createTabs(win.id!, 3, { hosts: ['b.test', 'a.test', 'c.test'] });
  await t.quiet(() => chrome.tabs.update(x.id!, { pinned: true }));
  const sorted = (p: Promise<chrome.tabs.Tab[]>) => p.then((r) => r.map((tab) => tab.index).sort());
  t.record('active', await sorted(chrome.tabs.query({ windowId: win.id, active: true })));
  t.record('pinned', await sorted(chrome.tabs.query({ windowId: win.id, pinned: true })));
  t.record('unpinned', await sorted(chrome.tabs.query({ windowId: win.id, pinned: false })));
  t.record('index2', await sorted(chrome.tabs.query({ windowId: win.id, index: 2 })));
  t.record('url a', await sorted(chrome.tabs.query({ windowId: win.id, url: 'http://a.test/*' })));
  t.record('url list', await sorted(chrome.tabs.query({ windowId: win.id, url: ['*://b.test/*', '*://c.test/'] })));
  t.record('title', await sorted(chrome.tabs.query({ windowId: win.id, title: 'c.test*' })));
  t.record('highlighted', await sorted(chrome.tabs.query({ windowId: win.id, highlighted: true })));
  t.record('status', await sorted(chrome.tabs.query({ windowId: win.id, status: 'complete' })));
  await t.attempt(() => chrome.tabs.query({ windowId: win.id, url: 'not a pattern' }));
});

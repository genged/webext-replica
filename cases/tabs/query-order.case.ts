import { defineCase } from '../../harness/case.js';

/** Measures the order of tabs.query results: is it index order within a window? */
export default defineCase('tabs/query-order', async (chrome, t) => {
  const win = await t.createWindow();
  const [a, b, c] = await t.createTabs(win.id!, 3);
  await t.quiet(() => chrome.tabs.move(a.id!, { index: -1 }));
  await t.quiet(() => chrome.tabs.move(c.id!, { index: 0 }));
  const r = await t.quiet(() => chrome.tabs.query({ windowId: win.id }));
  t.record('indexes in result order', r.map((x) => x.index));
  void b;
});

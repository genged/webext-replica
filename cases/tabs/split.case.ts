import { defineCase } from '../../harness/case.js';

/** tabs.createSplit / unsplit: Chrome's split view of two tabs. */
export default defineCase('tabs/split', async (chrome, t) => {
  const c = chrome as any;
  const win = await t.createWindow({ host: 'left.test' });
  const [a] = win.tabs!;
  const b = await chrome.tabs.create({ windowId: win.id, url: t.url('right.test'), active: false });
  await t.waitForLoad(b.id!);
  await t.attempt(() => c.tabs.createSplit([a.id, b.id]));
  const tabs = await t.quiet(() => chrome.tabs.query({ windowId: win.id }));
  t.record('split view ids', tabs.map((x: any) => (x.splitViewId === -1 ? -1 : 'set')));
  const split = tabs.find((x: any) => x.splitViewId !== -1) as any;
  if (split) await t.attempt(() => c.tabs.unsplit(split.splitViewId));
  const after = await t.quiet(() => chrome.tabs.query({ windowId: win.id }));
  t.record('after unsplit', after.map((x: any) => x.splitViewId));
  await t.attempt(() => c.tabs.createSplit([a.id]));
  await t.attempt(() => c.tabs.unsplit(987654321));
});

import { defineCase } from '../../harness/case.js';

/** sidePanel.open for one tab, from a real click on the extension's page. */
export default defineCase('sidePanel/open-tab', async (chrome, t) => {
  const c = chrome as any;
  const win = await t.createWindow({ host: 'a.test' });
  const tabId = win.tabs![0].id!;
  t.listen(c.sidePanel.onOpened);
  t.listen(c.sidePanel.onClosed);
  t.record('open for a tab', await t.host({ op: 'gesture', call: 'sidePanel.open', args: [{ tabId }] }));
  await t.wait(500);
  await t.attempt(() => c.sidePanel.close({ tabId }));
  await t.attempt(() => c.sidePanel.close({ windowId: win.id }));
  await t.wait(500);
  t.record('open for a tab and its window', await t.host({ op: 'gesture', call: 'sidePanel.open', args: [{ tabId, windowId: win.id }] }));
  await t.wait(500);
  await t.attempt(() => c.sidePanel.close({ tabId }));
  await t.attempt(() => c.sidePanel.close({ windowId: win.id }));
  await t.wait(500);
  t.record('open for a missing tab', await t.host({ op: 'gesture', call: 'sidePanel.open', args: [{ tabId: 987654 }] }));
}, { coversOptions: { 'sidePanel.open': ['options.tabId'] } });

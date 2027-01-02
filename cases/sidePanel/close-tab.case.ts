import { defineCase } from '../../harness/case.js';

/**
 * sidePanel.close({ tabId }) for a tab with a panel of its own (setOptions with its tabId):
 * open, not open, with its window, after setOptions changes the page or disables the panel, and
 * after the tab is gone. The click that opens a panel is made on a page in a new tab of the
 * focused window, so another window is focused first: switching tabs moves side panels.
 */
export default defineCase('sidePanel/close-tab', async (chrome, t) => {
  const c = chrome as any;
  const win = await t.createWindow({ host: 'a.test' });
  const tabId = win.tabs![0].id!;
  await t.createTabs(win.id!, 1);
  const other = await t.createWindow({ host: 'b.test' });
  t.listen(c.sidePanel.onOpened);
  t.listen(c.sidePanel.onClosed);
  const open = async (label: string, options: object) => {
    await t.quiet(() => chrome.windows.update(other.id!, { focused: true }));
    const r = (await t.host({ op: 'gesture', call: 'sidePanel.open', args: [options] })) as { error?: string };
    t.record(label, r.error ? { error: r.error.replace(String(tabId), '<tabId>') } : r); // the ID differs in every run
    await t.wait(500);
  };
  const close = async (options: object) => {
    await t.attempt(() => c.sidePanel.close(options));
    await t.wait(500);
  };
  const panels = async () => {
    const found: any[] = await t.quiet(() => c.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] }));
    t.record('open panels', found.map((x) => [new URL(x.documentUrl).pathname, x.tabId, x.windowId]));
  };

  // Options without a page are not a panel of its own: neither call takes them.
  await c.sidePanel.setOptions({ tabId, enabled: true });
  await close({ tabId });
  await open('open without a path', { tabId });

  await c.sidePanel.setOptions({ tabId, path: 'page.html' });
  await close({ tabId }); // not open
  await open('open', { tabId });
  await panels();
  await open('open it again', { tabId });
  await close({ windowId: win.id }); // the window's panel isn't open, and the tab's stays
  await panels();
  await close({ tabId, windowId: other.id });
  await close({ tabId, windowId: 987654321 });
  await open('open with another window', { tabId, windowId: other.id });
  await close({ tabId });
  await panels();
  await close({ tabId });

  await open('open with its window', { tabId, windowId: win.id });
  await close({ tabId, windowId: win.id });
  await panels();

  await open('open, then change the page', { tabId });
  await c.sidePanel.setOptions({ tabId, path: 'options.html' });
  await t.wait(500);
  await panels();
  await close({ tabId });

  await open('open, then disable', { tabId });
  await c.sidePanel.setOptions({ tabId, enabled: false });
  await t.wait(500);
  await panels();
  await close({ tabId });
  await open('open while disabled', { tabId });

  await c.sidePanel.setOptions({ tabId, enabled: true });
  await open('open, then close the tab', { tabId });
  await t.quiet(() => chrome.tabs.remove(tabId));
  await t.wait(500);
  await panels();
  await close({ tabId });
  await close({ tabId, windowId: win.id });
  await close({ tabId: -1 });
  await close({ tabId: 'x' });
  await close({ tabId: null });
  await close({ tabId: null, windowId: win.id });
}, { coversOptions: { 'sidePanel.open': ['options.tabId', 'options.windowId'] } });

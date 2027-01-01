import { defineCase } from '../../harness/case.js';

/**
 * A window's side panel and one tab's own panel, both open: what sidePanel.close closes by tabId
 * and by windowId, and closing the window. Another window is focused before each click: see
 * sidePanel/close-tab.
 */
export default defineCase('sidePanel/close-tab-and-window', async (chrome, t) => {
  const c = chrome as any;
  const win = await t.createWindow({ host: 'a.test' });
  const tabId = win.tabs![0].id!;
  const second = await t.createWindow({ host: 'c.test' });
  const third = await t.createWindow({ host: 'd.test' });
  const other = await t.createWindow({ host: 'b.test' });
  t.listen(c.sidePanel.onOpened);
  t.listen(c.sidePanel.onClosed);
  const open = async (label: string, options: object) => {
    await t.quiet(() => chrome.windows.update(other.id!, { focused: true }));
    t.record(label, await t.host({ op: 'gesture', call: 'sidePanel.open', args: [options] }));
    await t.wait(500);
  };
  const close = async (options: object) => {
    await t.attempt(() => c.sidePanel.close(options));
    await t.wait(500);
  };
  const panels = async () => {
    const found: any[] = await t.quiet(() => c.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] }));
    t.record('open panels', found.map((x) => new URL(x.documentUrl).pathname).sort());
  };

  // The tab gets a panel of its own while the window's is open: closing the tab's closes that.
  await open('open for the window', { windowId: win.id });
  await c.sidePanel.setOptions({ tabId, path: 'page.html' });
  await t.wait(500);
  await close({ tabId });
  await close({ windowId: win.id });

  // With a panel of its own, the active tab gets that one when its window's is opened.
  await open('open for the window of a tab with a panel', { windowId: win.id });
  await panels();
  await close({ windowId: win.id });
  await panels();
  await close({ tabId });
  await panels();

  // Both open.
  const tab2 = second.tabs![0].id!;
  await open('open for the second window', { windowId: second.id });
  await c.sidePanel.setOptions({ tabId: tab2, path: 'page.html' });
  await t.wait(500);
  await panels();
  await open('open for its tab', { tabId: tab2 });
  await panels();
  await close({ windowId: second.id });
  await panels();
  await close({ tabId: tab2 });
  await panels();

  await open('open for the tab, then close its window', { tabId });
  await t.quiet(() => chrome.windows.remove(win.id!));
  await t.wait(500);
  await panels();
  await open('open for a third window, then close it', { windowId: third.id });
  await t.quiet(() => chrome.windows.remove(third.id!));
  await t.wait(500);
  await panels();
}, { coversOptions: { 'sidePanel.open': ['options.tabId', 'options.windowId'] } });

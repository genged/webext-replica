import { defineCase } from '../../harness/case.js';

/**
 * sidePanel.close after switching tabs: the panel of a tab that isn't active, of an active tab while
 * another tab's is open too, and the window's after a tab's replaced it. Another window is focused
 * before each click: see sidePanel/close-tab.
 */
export default defineCase('sidePanel/switch-tabs-close', async (chrome, t) => {
  const c = chrome as any;
  const windows: Array<{ id: number; a: number; b: number }> = [];
  for (const host of ['a.test', 'c.test']) {
    const win = await t.createWindow({ host });
    const [b] = await t.createTabs(win.id!, 1);
    windows.push({ id: win.id!, a: win.tabs![0].id!, b: b.id! });
  }
  const other = await t.createWindow({ host: 'b.test' });
  t.listen(c.sidePanel.onOpened);
  t.listen(c.sidePanel.onClosed);
  const panels = async (label: string) => {
    await t.wait(500);
    const found: any[] = await t.quiet(() => c.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] }));
    t.record(label, found.map((x) => new URL(x.documentUrl).pathname).sort());
  };
  const open = async (label: string, options: object) => {
    await t.quiet(() => chrome.windows.update(other.id!, { focused: true }));
    t.record(label, await t.host({ op: 'gesture', call: 'sidePanel.open', args: [options] }));
    await panels('panels');
  };
  const show = async (label: string, tabId: number) => {
    await chrome.tabs.update(tabId, { active: true });
    await panels(label);
  };
  const close = async (label: string, options: object) => {
    await c.sidePanel.close(options);
    await panels(label);
  };

  const [own, over] = windows;
  // Both tabs have a panel of their own, and both are open.
  await c.sidePanel.setOptions({ tabId: own.a, path: 'page.html' });
  await c.sidePanel.setOptions({ tabId: own.b, path: 'options.html' });
  await open('open for a tab', { tabId: own.a });
  await show('to the other tab', own.b);
  await close('after closing the inactive tab\'s', { tabId: own.a });
  await show('to the first', own.a);
  await close('after closing the active tab\'s', { tabId: own.a });
  await show('to the other tab again', own.b);
  await close('after closing the other\'s', { tabId: own.b });

  // A tab's panel replaced the window's, which fired onClosed.
  await open('open for the window', { windowId: over.id });
  await c.sidePanel.setOptions({ tabId: over.a, path: 'page.html' });
  await open('open for its tab', { tabId: over.a });
  await show('to a tab without its own', over.b);
  await close('after closing the inactive tab\'s', { tabId: over.a });
  await close('after closing the window\'s', { windowId: over.id });
  await show('back to the first', over.a);
  await close('after closing the active tab\'s', { tabId: over.a });
}, { coversOptions: { 'sidePanel.open': ['options.tabId', 'options.windowId'] } });

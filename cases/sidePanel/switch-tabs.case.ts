import { defineCase } from '../../harness/case.js';

/**
 * Switching tabs while a side panel is open: from the window's panel to a tab with a panel of its
 * own and back, from a tab's own panel to another tab's, and from a tab's own panel opened over the
 * window's. Another window is focused before each click: see sidePanel/close-tab.
 */
export default defineCase('sidePanel/switch-tabs', async (chrome, t) => {
  const c = chrome as any;
  const windows: Array<{ id: number; a: number; b: number; d: number }> = [];
  for (const host of ['a.test', 'c.test', 'd.test']) {
    const win = await t.createWindow({ host });
    const [b, d] = await t.createTabs(win.id!, 2);
    windows.push({ id: win.id!, a: win.tabs![0].id!, b: b.id!, d: d.id! });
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

  const [shared, own, over] = windows;
  // The window's panel is open; tab a has a page of its own that was never opened.
  await c.sidePanel.setOptions({ tabId: shared.a, path: 'page.html' });
  await show('to a tab without its own, none open', shared.b);
  await show('to the tab with its own, none open', shared.a);
  await t.quiet(() => chrome.tabs.update(shared.b, { active: true }));
  await open('open for the window', { windowId: shared.id });
  await show('to a tab without its own', shared.d);
  await show('to a tab with its own, never opened', shared.a);
  await show('back to a tab without its own', shared.b);
  await c.sidePanel.close({ windowId: shared.id });
  await panels('after closing the window\'s');
  await show('to the tab with its own, all closed', shared.a);

  // Tabs a and b each have a page of their own, and only a's is opened.
  await c.sidePanel.setOptions({ tabId: own.a, path: 'page.html' });
  await c.sidePanel.setOptions({ tabId: own.b, path: 'options.html' });
  await open('open for a tab', { tabId: own.a });
  await show('to another tab with its own, never opened', own.b);
  await show('back to the first', own.a);
  await show('to a tab without its own', own.d);
  await show('back to the first again', own.a);
  await show('to a tab without its own again', own.d);
  await c.sidePanel.close({ windowId: own.id });
  await panels('after closing the window\'s');
  await show('back to the first a third time', own.a);
  await show('to a tab without its own a third time', own.d);

  // Tab a's opened over the window's.
  await c.sidePanel.setOptions({ tabId: over.a, path: 'page.html' });
  await t.quiet(() => chrome.tabs.update(over.b, { active: true }));
  await open('open for the window', { windowId: over.id });
  await t.quiet(() => chrome.tabs.update(over.a, { active: true }));
  await c.sidePanel.setOptions({ tabId: over.a, enabled: true });
  await open('open for its tab', { tabId: over.a });
  await show('to a tab without its own', over.b);
  await show('back to the first', over.a);
  await c.sidePanel.close({ windowId: over.id });
  await panels('after closing the window\'s, not showing');
  await c.sidePanel.close({ tabId: over.a });
  await panels('after closing the tab\'s');
}, { coversOptions: { 'sidePanel.open': ['options.tabId', 'options.windowId'] } });

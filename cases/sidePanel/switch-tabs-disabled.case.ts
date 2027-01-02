import { defineCase } from '../../harness/case.js';

/**
 * Switching from a tab showing its own side panel, or the window's, to a tab that has none:
 * disabled for that tab, or for every tab without its own. Another window is focused before each
 * click: see sidePanel/close-tab.
 */
export default defineCase('sidePanel/switch-tabs-disabled', async (chrome, t) => {
  const c = chrome as any;
  const windows: Array<{ id: number; a: number; b: number }> = [];
  for (const host of ['a.test', 'c.test', 'd.test']) {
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

  const [tab, shared, all] = windows;
  await c.sidePanel.setOptions({ tabId: tab.a, path: 'page.html' });
  await c.sidePanel.setOptions({ tabId: tab.b, enabled: false });
  await open('open for a tab', { tabId: tab.a });
  await show('to a disabled tab', tab.b);
  await show('back to the first', tab.a);
  await close('after closing the tab\'s', { tabId: tab.a });

  await c.sidePanel.setOptions({ tabId: shared.b, enabled: false });
  await open('open for the window', { windowId: shared.id });
  await show('to a disabled tab', shared.b);
  await show('back to the first', shared.a);
  await close('after closing the window\'s', { windowId: shared.id });

  await c.sidePanel.setOptions({ enabled: false });
  await c.sidePanel.setOptions({ tabId: all.a, path: 'page.html', enabled: true });
  await open('open for a tab', { tabId: all.a });
  await show('to a tab without its own', all.b);
  await show('back to the first', all.a);
  await close('after closing the tab\'s', { tabId: all.a });
  await c.sidePanel.setOptions({ enabled: true });
}, { coversOptions: { 'sidePanel.open': ['options.tabId', 'options.windowId'] } });

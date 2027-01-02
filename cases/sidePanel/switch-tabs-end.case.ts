import { defineCase } from '../../harness/case.js';

/**
 * A tab's own side panel and its window's are both open after switching tabs and back, then the
 * tab's is disabled, or the tab or the window is closed. Another window is focused before each
 * click: see sidePanel/close-tab.
 */
export default defineCase('sidePanel/switch-tabs-end', async (chrome, t) => {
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

  const both = async ({ a, b }: { a: number; b: number }) => {
    await c.sidePanel.setOptions({ tabId: a, path: 'page.html' });
    await open('open for a tab', { tabId: a });
    await show('to the other tab', b);
  };
  const [disable, remove, closeWindow] = windows;
  await both(disable);
  await show('back to the first', disable.a);
  await c.sidePanel.setOptions({ tabId: disable.a, enabled: false });
  await panels('after disabling the active tab\'s');
  await show('to the other tab', disable.b);

  await both(remove);
  await show('back to the first', remove.a);
  await chrome.tabs.remove(remove.a);
  await panels('after removing the active tab');

  await both(closeWindow);
  await chrome.windows.remove(closeWindow.id);
  await panels('after closing the window');
}, { coversOptions: { 'sidePanel.open': ['options.tabId', 'options.windowId'] } });

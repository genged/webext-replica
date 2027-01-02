import { defineCase } from '../../harness/case.js';

/**
 * A tab's own side panel opened over its window's, then the tab's is disabled, or the tab is
 * removed, while it is the active tab. Another window is focused before each click: see
 * sidePanel/close-tab.
 */
export default defineCase('sidePanel/end-tab-over-window', async (chrome, t) => {
  const c = chrome as any;
  const windows: Array<{ id: number; a: number }> = [];
  for (const host of ['a.test', 'c.test']) {
    const win = await t.createWindow({ host });
    await t.createTabs(win.id!, 1);
    windows.push({ id: win.id!, a: win.tabs![0].id! });
  }
  const other = await t.createWindow({ host: 'b.test' });
  t.listen(c.sidePanel.onOpened);
  t.listen(c.sidePanel.onClosed);
  const open = async (label: string, options: object) => {
    await t.quiet(() => chrome.windows.update(other.id!, { focused: true }));
    t.record(label, await t.host({ op: 'gesture', call: 'sidePanel.open', args: [options] }));
  };
  const panels = async (label: string) => {
    await t.wait(500);
    const found: any[] = await t.quiet(() => c.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] }));
    t.record(label, found.map((x) => new URL(x.documentUrl).pathname).sort());
  };
  const openBoth = async ({ id, a }: { id: number; a: number }) => {
    await t.quiet(() => chrome.tabs.update(a, { active: true }));
    await open('open for the window', { windowId: id });
    await panels("panels after opening the window's");
    await c.sidePanel.setOptions({ tabId: a, path: 'page.html' });
    await open('open for the tab', { tabId: a });
    await panels("panels after opening the tab's");
  };

  const [disable, remove] = windows;
  await openBoth(disable);
  await c.sidePanel.setOptions({ tabId: disable.a, enabled: false });
  await panels("panels after disabling the tab's");

  await openBoth(remove);
  await chrome.tabs.remove(remove.a);
  await panels('panels after removing the tab');
}, { coversOptions: { 'sidePanel.open': ['options.tabId', 'options.windowId'] } });

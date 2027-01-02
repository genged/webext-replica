import { defineCase } from '../../harness/case.js';

/**
 * A tab's own side panel is open, then another tab of its window becomes active, and then the
 * first tab's panel is disabled, gets another page, or the tab is removed. Each in a window of its
 * own, with another window focused before the click: see sidePanel/close-tab.
 */
export default defineCase('sidePanel/change-inactive-tab', async (chrome, t) => {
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
  const openThenSwitch = async ({ a, b }: { a: number; b: number }) => {
    await t.quiet(() => chrome.tabs.update(a, { active: true }));
    await c.sidePanel.setOptions({ tabId: a, path: 'page.html' });
    await t.quiet(() => chrome.windows.update(other.id!, { focused: true }));
    t.record('open', await t.host({ op: 'gesture', call: 'sidePanel.open', args: [{ tabId: a }] }));
    await panels('panels after opening');
    await chrome.tabs.update(b, { active: true });
    await panels('panels after switching to the other tab');
  };

  const [disable, change, remove] = windows;
  await openThenSwitch(disable);
  await c.sidePanel.setOptions({ tabId: disable.a, enabled: false });
  await panels('panels after disabling the first');
  await chrome.tabs.update(disable.a, { active: true });
  await panels('panels after switching back');

  await openThenSwitch(change);
  await c.sidePanel.setOptions({ tabId: change.a, path: 'options.html' });
  await panels('panels after changing the page');
  await chrome.tabs.update(change.a, { active: true });
  await panels('panels after switching back');
  await t.attempt(() => c.sidePanel.close({ tabId: change.a }));
  await panels('panels after closing it');

  await openThenSwitch(remove);
  await chrome.tabs.remove(remove.a);
  await panels('panels after removing the first tab');
}, { coversOptions: { 'sidePanel.open': ['options.tabId'] } });

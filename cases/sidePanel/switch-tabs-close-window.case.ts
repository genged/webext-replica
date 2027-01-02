import { defineCase } from '../../harness/case.js';

/**
 * Closing the window's side panel while another tab's own is open: after the tab's replaced the
 * window's, after sidePanel.close for the inactive tab, after neither, and after
 * showing it again; then opening them again.
 * Another window is focused before each click: see sidePanel/close-tab.
 */
export default defineCase('sidePanel/switch-tabs-close-window', async (chrome, t) => {
  const c = chrome as any;
  const windows: Array<{ id: number; a: number; b: number }> = [];
  for (const host of ['a.test', 'c.test', 'd.test', 'e.test']) {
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

  const [replaced, closedFirst, neither, shownAgain] = windows;
  await open('open for the window', { windowId: replaced.id });
  await c.sidePanel.setOptions({ tabId: replaced.a, path: 'page.html' });
  await open('open for its tab', { tabId: replaced.a });
  await show('to the other tab', replaced.b);
  await close('after closing the window\'s', { windowId: replaced.id });
  await show('back to the first', replaced.a);

  await c.sidePanel.setOptions({ tabId: closedFirst.a, path: 'page.html' });
  await open('open for a tab', { tabId: closedFirst.a });
  await show('to the other tab', closedFirst.b);
  await close('after closing the inactive tab\'s', { tabId: closedFirst.a });
  await close('after closing the window\'s', { windowId: closedFirst.id });
  await show('back to the first', closedFirst.a);

  await c.sidePanel.setOptions({ tabId: neither.a, path: 'page.html' });
  await open('open for a tab', { tabId: neither.a });
  await show('to the other tab', neither.b);
  await close('after closing the window\'s', { windowId: neither.id });
  await open('open for the window again', { windowId: neither.id });
  await close('after closing the window\'s again', { windowId: neither.id });
  await show('back to the first', neither.a);
  await open('open for its tab again', { tabId: neither.a });
  await show('to the other tab', neither.b);

  await c.sidePanel.setOptions({ tabId: shownAgain.a, path: 'page.html' });
  await open('open for a tab', { tabId: shownAgain.a });
  await show('to the other tab', shownAgain.b);
  await close('after closing the inactive tab\'s', { tabId: shownAgain.a });
  await show('back to the first', shownAgain.a);
  await show('to the other tab again', shownAgain.b);
  await close('after closing the window\'s', { windowId: shownAgain.id });
}, { coversOptions: { 'sidePanel.open': ['options.tabId', 'options.windowId'] } });

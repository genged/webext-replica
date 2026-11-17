import { defineCase } from '../../harness/case.js';

/** tabs.discard, goBack/goForward, and zoom. */
export default defineCase('tabs/discard-history-zoom', async (chrome, t) => {
  const win = await t.createWindow();
  const [a, b] = await t.createTabs(win.id!, 2);
  t.listen(chrome.tabs.onUpdated);
  t.listen(chrome.tabs.onZoomChange);
  t.listen(chrome.tabs.onReplaced);
  // discard
  // Discarding replaces the tab: it comes back with a new ID (tabs.onReplaced).
  const d = (await chrome.tabs.discard(a.id!))!;
  await t.attempt(() => chrome.tabs.get(a.id!));
  await chrome.tabs.get(d.id!);
  await t.attempt(() => chrome.tabs.discard(win.tabs![0].id!)); // the active tab
  await t.attempt(() => chrome.tabs.discard(987654321));
  await chrome.tabs.update(d.id!, { active: true }); // reloads the discarded tab
  await t.waitForLoad(d.id!);
  await chrome.tabs.get(d.id!);
  // history
  await chrome.tabs.update(b.id!, { url: t.url('second.test') });
  await t.waitForLoad(b.id!);
  // Navigations made without a user gesture are skipped by Back (Chrome's history intervention).
  await t.attempt(() => chrome.tabs.goBack(b.id!));
  await t.attempt(() => chrome.tabs.goForward(b.id!));
  await chrome.tabs.get(b.id!);
  // zoom
  await chrome.tabs.getZoom(b.id!);
  await chrome.tabs.getZoomSettings(b.id!);
  await chrome.tabs.setZoom(b.id!, 1.5);
  await chrome.tabs.getZoom(b.id!);
  await chrome.tabs.setZoom(b.id!, 0);
  await chrome.tabs.getZoom(b.id!);
  await chrome.tabs.setZoomSettings(b.id!, { mode: 'automatic' as any, scope: 'per-tab' as any });
  await chrome.tabs.getZoomSettings(b.id!);
  await t.attempt(() => chrome.tabs.setZoom(b.id!, 99));
  await t.attempt(() => chrome.tabs.setZoomSettings(b.id!, { mode: 'disabled' as any, scope: 'per-origin' as any }));
}, { ordering: { perTab: ['tabs.onUpdated'] } });

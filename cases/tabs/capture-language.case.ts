import { defineCase } from '../../harness/case.js';

/** tabs.captureVisibleTab and tabs.detectLanguage (shape only: pixels and text depend on the page). */
export default defineCase('tabs/capture-language', async (chrome, t) => {
  const win = await t.createWindow();
  // At most 2 captures per second (MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND): space them out.
  const shot = await t.quiet(() => chrome.tabs.captureVisibleTab(win.id!, { format: 'png' as any }));
  t.record('png', shot.slice(0, 22));
  await t.wait(1100);
  const jpeg = await t.quiet(() => chrome.tabs.captureVisibleTab(win.id!, { format: 'jpeg' as any, quality: 50 }));
  t.record('jpeg', jpeg.slice(0, 23));
  await t.wait(1100);
  const dflt = await t.quiet(() => chrome.tabs.captureVisibleTab(win.id!));
  t.record('default format', dflt.slice(0, 22));
  await t.wait(1100);
  await t.attempt(() => chrome.tabs.captureVisibleTab(987654321));
  await t.wait(1100);
  // Three at once: the third exceeds the quota.
  const burst = await t.quiet(() => Promise.allSettled([0, 1, 2].map(() => chrome.tabs.captureVisibleTab(win.id!))));
  t.record('burst', burst.map((r) => (r.status === 'fulfilled' ? 'ok' : String((r.reason as Error).message))));
  await t.wait(1100);
  await chrome.tabs.detectLanguage(win.tabs![0].id!);
  await t.attempt(() => chrome.tabs.detectLanguage(987654321));
}, {
  covers: ['tabs.captureVisibleTab'],
  coversOptions: { 'tabs.captureVisibleTab': ['windowId', 'options', 'options.format', 'options.format=png', 'options.format=jpeg', 'options.quality'] },
});

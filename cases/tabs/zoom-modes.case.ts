import { defineCase } from '../../harness/case.js';

/** tabs.setZoom in each zoom mode: automatic, manual and disabled. */
export default defineCase('tabs/zoom-modes', async (chrome, t) => {
  const win = await t.createWindow({ host: 'zoom.test' });
  const tab = win.tabs![0].id!;
  t.listen(chrome.tabs.onZoomChange);
  await chrome.tabs.setZoomSettings(tab, { mode: 'manual' as any });
  await chrome.tabs.getZoomSettings(tab);
  await t.attempt(() => chrome.tabs.setZoom(tab, 2));
  await chrome.tabs.getZoom(tab);
  await chrome.tabs.setZoomSettings(tab, { mode: 'disabled' as any });
  await chrome.tabs.getZoomSettings(tab);
  await chrome.tabs.getZoom(tab);
  await t.attempt(() => chrome.tabs.setZoom(tab, 2));
  await t.attempt(() => chrome.tabs.setZoom(tab, 1));
  await t.attempt(() => chrome.tabs.setZoom(tab, 0));
  await chrome.tabs.getZoom(tab);
  await chrome.tabs.setZoomSettings(tab, { mode: 'automatic' as any });
  await chrome.tabs.getZoomSettings(tab);
  await chrome.tabs.getZoom(tab);
  await t.attempt(() => chrome.tabs.setZoom(tab, 1.25));
  await chrome.tabs.getZoom(tab);
  await chrome.tabs.setZoomSettings(tab, { mode: 'automatic' as any, scope: 'per-origin' as any });
  await chrome.tabs.setZoomSettings(tab, { defaultZoomFactor: 1.5 } as any);
  await chrome.tabs.getZoomSettings(tab);
  await chrome.tabs.setZoom(tab, 0); // back to the default: zoom is kept per origin in the profile
}, { freshProfile: true });

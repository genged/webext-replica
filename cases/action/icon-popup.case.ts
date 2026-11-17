import { defineCase } from '../../harness/case.js';

/** action.setIcon and action.openPopup. */
export default defineCase('action/icon-popup', async (chrome, t) => {
  const c = chrome as any;
  const pixels = { width: 1, height: 1, data: new Uint8ClampedArray([255, 0, 0, 255]), colorSpace: 'srgb' };
  await t.attempt(() => c.action.setIcon({ imageData: pixels }));
  await t.attempt(() => c.action.setIcon({ imageData: { 16: pixels } }));
  await t.attempt(() => c.action.setIcon({ path: 'missing.png' }));
  await t.attempt(() => c.action.setIcon({}));
  await t.createWindow(); // openPopup needs an active (focused) browser window
  await t.attempt(() => chrome.action.openPopup());
  await chrome.action.setPopup({ popup: 'page.html' });
  await t.attempt(() => chrome.action.openPopup());
  await t.wait(300);
  await chrome.action.setPopup({ popup: '' });
});

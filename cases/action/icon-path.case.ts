import { defineCase } from '../../harness/case.js';

/** action.setIcon with a path, for every tab or one; badge colors for one tab. */
export default defineCase('action/icon-path', async (chrome, t) => {
  const win = await t.createWindow({ host: 'a.test' });
  const tabId = win.tabs![0].id!;
  await chrome.action.setIcon({ path: 'icon.png' });
  await chrome.action.setIcon({ path: '/icon.png' });
  await chrome.action.setIcon({ path: { 16: 'icon.png', 32: 'icon.png' } });
  await chrome.action.setIcon({ path: 'icon.png', tabId });
  await t.attempt(() => chrome.action.setIcon({ path: 'icon.png', tabId: 987654 }));
  await t.attempt(() => chrome.action.setIcon({ path: { 16: 'missing.png' } }));
  await chrome.action.setBadgeBackgroundColor({ color: '#ff0000', tabId });
  await chrome.action.setBadgeBackgroundColor({ color: [0, 0, 255, 255] });
  await chrome.action.getBadgeBackgroundColor({ tabId });
  await chrome.action.getBadgeBackgroundColor({});
  await t.attempt(() => chrome.action.setBadgeBackgroundColor({ color: '#00ff00', tabId: 987654 }));
  await chrome.action.setBadgeBackgroundColor({ color: '#00ff00', tabId });
  await chrome.action.getBadgeBackgroundColor({ tabId });
  await t.quiet(() => chrome.action.setBadgeBackgroundColor({ color: [0, 0, 0, 0] }));
});

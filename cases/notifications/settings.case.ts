import { defineCase } from '../../harness/case.js';

/**
 * Blocking the extension's notifications from the popup's inline settings (its gear: Chrome
 * 157 shows "Block all notifications from this app" there; notifications.onShowSettings no
 * longer fires): onPermissionLevelChanged, and what a blocked extension gets. The extension
 * can't unblock itself, so each run gets a new profile.
 */
export default defineCase('notifications/settings', async (chrome, t) => {
  await t.createWindow({ host: 'note.test' });
  t.listen(chrome.notifications.onPermissionLevelChanged);
  t.listen(chrome.notifications.onClosed);
  const icon = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  await chrome.notifications.getPermissionLevel();
  await chrome.notifications.create('s1', { type: 'basic' as any, iconUrl: icon, title: 'Replica', message: 'Settings', requireInteraction: true });
  await t.wait(1000);
  await t.host({ op: 'notificationSettings', choices: ['block'] });
  await chrome.notifications.getPermissionLevel();
  await t.attempt(() => chrome.notifications.getAll());
  await t.attempt(() => chrome.notifications.create('s2', { type: 'basic' as any, iconUrl: icon, title: 'Replica', message: 'While blocked' }));
  await t.attempt(() => chrome.notifications.clear('s1'));
}, { freshProfile: true });

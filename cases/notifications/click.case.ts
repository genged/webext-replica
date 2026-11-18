import { defineCase } from '../../harness/case.js';

/** notifications.onClicked and onButtonClicked when the user clicks Chrome's notification popup. */
export default defineCase('notifications/click', async (chrome, t) => {
  await t.quiet(async () => {
    for (const id of Object.keys(await chrome.notifications.getAll())) await chrome.notifications.clear(id);
  });
  await t.createWindow({ host: 'note.test' });
  t.listen(chrome.notifications.onClicked);
  t.listen(chrome.notifications.onButtonClicked);
  t.listen(chrome.notifications.onClosed);
  // A 1x1 PNG.
  const icon = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const options = { type: 'basic' as any, iconUrl: icon, title: 'Replica', message: 'Click me', buttons: [{ title: 'First' }, { title: 'Second' }], requireInteraction: true };
  // One popup on screen at a time: each is cleared before the next.
  for (const [id, at] of [['b0', { button: 0 }], ['b1', { button: 1 }], ['body', 'body']] as const) {
    await chrome.notifications.create(id, options);
    await t.wait(1000);
    await t.host({ op: 'clickNotification', at });
    await chrome.notifications.getAll();
    await chrome.notifications.clear(id);
    await t.wait(500);
  }
  await t.quiet(async () => {
    for (const id of Object.keys(await chrome.notifications.getAll())) await chrome.notifications.clear(id);
  });
}, { covers: ['notifications.onClicked', 'notifications.onButtonClicked'] });

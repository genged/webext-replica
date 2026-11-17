import { defineCase } from '../../harness/case.js';

const ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** Creating, updating, listing and clearing notifications. */
export default defineCase('notifications/lifecycle', async (chrome, t) => {
  const c = chrome as any;
  t.listen(chrome.notifications.onClosed);
  await chrome.notifications.create('n1', { type: 'basic' as any, iconUrl: ICON, title: 'Hello', message: 'World' });
  await chrome.notifications.getAll();
  await chrome.notifications.update('n1', { title: 'Updated' });
  await chrome.notifications.update('missing', { title: 'x' });
  const generated = await t.quiet(() => chrome.notifications.create({ type: 'basic' as any, iconUrl: ICON, title: 'Generated', message: 'id' }));
  t.record('generated id', { type: typeof generated, length: generated.length, sameAsN1: generated === 'n1' });
  await chrome.notifications.create('n1', { type: 'basic' as any, iconUrl: ICON, title: 'Again', message: 'replaces n1' });
  await chrome.notifications.getAll().then((all) => Object.keys(all).length);
  await chrome.notifications.clear('n1');
  await chrome.notifications.clear('n1');
  await chrome.notifications.clear(generated);
  await chrome.notifications.getAll();
  await chrome.notifications.getPermissionLevel();
  await t.attempt(() => c.notifications.create('bad', { type: 'basic', title: 'no icon or message' }));
  await t.attempt(() => c.notifications.create('bad2', { title: 'no type' }));
  await t.attempt(() => c.notifications.create('bad3', { type: 'nope', iconUrl: ICON, title: 'x', message: 'y' }));
  await t.attempt(() => c.notifications.create('bad4', { type: 'list', iconUrl: ICON, title: 'x', message: 'y' }));
  await t.attempt(() => c.notifications.create('bad5', { type: 'progress', iconUrl: ICON, title: 'x', message: 'y', progress: 150 }));
  await t.attempt(() => c.notifications.create());
  await chrome.notifications.getAll();
});

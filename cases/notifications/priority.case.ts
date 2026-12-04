import { defineCase } from '../../harness/case.js';

const ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** Notification priorities from -2 to 2, and outside that, on create and on update. */
export default defineCase('notifications/priority', async (chrome, t) => {
  const c = chrome as any;
  const clearAll = () =>
    t.quiet(async () => {
      for (const id of Object.keys(await chrome.notifications.getAll())) await chrome.notifications.clear(id);
    });
  await clearAll();
  t.listen(chrome.notifications.onClosed);
  const base = { type: 'basic', iconUrl: ICON, title: 'Priority', message: 'm' };
  for (const priority of [-3, -2, -1, 0, 1, 2, 3]) {
    await t.attempt(() => c.notifications.create(`p${priority}`, { ...base, priority }));
    await chrome.notifications.getAll();
    await clearAll(); // one popup on screen at a time
  }
  await t.attempt(() => c.notifications.create('fraction', { ...base, priority: 0.5 }));
  await chrome.notifications.create('u', base as any);
  for (const priority of [-3, -2, -1, 0, 1, 2, 3]) {
    await t.attempt(() => c.notifications.update('u', { priority }));
    await chrome.notifications.getAll();
  }
  // A notification made with a priority, updated without one and to another.
  await chrome.notifications.create('high', { ...base, priority: 2 } as any);
  await chrome.notifications.update('high', { title: 'still high' });
  await t.attempt(() => c.notifications.update('high', { priority: -1 }));
  await chrome.notifications.getAll();
  await t.attempt(() => c.notifications.update('missing', { priority: -1 }));
  await clearAll();
});

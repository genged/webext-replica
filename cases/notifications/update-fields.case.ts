import { defineCase } from '../../harness/case.js';

const ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/**
 * notifications.update to another type, with and without the fields that type needs on
 * create, and progress values in and out of range. Then the options that only change what a
 * notification looks like, on create and on update.
 */
export default defineCase('notifications/update-fields', async (chrome, t) => {
  const c = chrome as any;
  const clearAll = () =>
    t.quiet(async () => {
      for (const id of Object.keys(await chrome.notifications.getAll())) await chrome.notifications.clear(id);
    });
  await clearAll();
  t.listen(chrome.notifications.onClosed);
  const base = { type: 'basic', iconUrl: ICON, title: 'Update', message: 'm' };
  const update = async (id: string, options: unknown) => {
    await t.attempt(() => c.notifications.update(id, options));
    await chrome.notifications.getAll();
  };
  await chrome.notifications.create('n', base as any);
  // To each type without what create requires for it.
  await update('n', { type: 'list' });
  await update('n', { type: 'image' });
  await update('n', { type: 'progress' });
  await update('n', { type: 'basic' });
  await update('n', { type: 'nope' });
  // With it.
  await update('n', { type: 'list', items: [{ title: 'one', message: 'first' }, { title: 'two', message: 'second' }] });
  await update('n', { items: [] });
  await update('n', { type: 'image', imageUrl: ICON });
  await update('n', { type: 'progress', progress: 50 });
  await update('n', { progress: 100 });
  await update('n', { progress: 0 });
  await update('n', { progress: -1 });
  await update('n', { progress: 101 });
  await update('n', { progress: 50.5 });
  await update('n', { type: 'basic' });
  // Fields of another type on a basic notification.
  await chrome.notifications.create('b', base as any);
  await update('b', { progress: 50 });
  await update('b', { progress: -1 });
  await update('b', { progress: 101 });
  await update('b', { items: [{ title: 'one', message: 'first' }] });
  await update('b', { imageUrl: ICON });
  // A refused update changes nothing: the type is still basic afterwards. An empty list of
  // items is no items.
  await update('b', { type: 'progress', progress: 101 });
  await update('b', { progress: 50 });
  await update('b', { type: 'list', progress: 50 });
  await update('b', { items: [] });
  await update('b', { type: 'progress', priority: -1 });
  await update('b', { progress: 50 });
  // Taking away what create requires.
  await update('b', { title: '' });
  await update('b', { message: '' });
  await update('b', { iconUrl: '' });
  await update('b', {});
  await clearAll();
  // What only changes the look, the sound or the timing.
  const look = { contextMessage: 'context', expandedMessage: 'expanded', eventTime: 1_700_000_000_000, isClickable: true, requireInteraction: true, silent: true, buttons: [{ title: 'First' }, { title: 'Second' }] };
  await t.attempt(() => c.notifications.create('look', { ...base, ...look }));
  await update('look', { ...look, message: 'changed', contextMessage: 'other', silent: false, requireInteraction: false, isClickable: false, buttons: [{ title: 'Only' }] });
  await update('look', { buttons: [] });
  await update('look', { buttons: [{ title: '1' }, { title: '2' }, { title: '3' }] });
  await t.attempt(() => c.notifications.create('list', { ...base, type: 'list', items: [{ title: 'one', message: 'first' }] }));
  await t.attempt(() => c.notifications.create('image', { ...base, type: 'image', imageUrl: ICON }));
  await t.attempt(() => c.notifications.create('image-less', { ...base, type: 'image' }));
  await t.attempt(() => c.notifications.create('progress', { ...base, type: 'progress', progress: 0 }));
  await t.attempt(() => c.notifications.create('progress-less', { ...base, type: 'progress' }));
  await t.attempt(() => c.notifications.create('progress-low', { ...base, type: 'progress', progress: -1 }));
  await t.attempt(() => c.notifications.create('basic-progress', { ...base, progress: 150 }));
  await t.attempt(() => c.notifications.create('basic-items', { ...base, items: [{ title: 'one', message: 'first' }] }));
  await t.attempt(() => c.notifications.create('basic-image', { ...base, imageUrl: ICON }));
  await t.attempt(() => c.notifications.create('basic-no-items', { ...base, items: [] }));
  await t.attempt(() => c.notifications.create('list-empty', { ...base, type: 'list', items: [] }));
  await t.attempt(() => c.notifications.create('progress-full', { ...base, type: 'progress', progress: 100 }));
  await t.attempt(() => c.notifications.create('progress-high', { ...base, type: 'progress', progress: 101 }));
  await t.attempt(() => c.notifications.create('three-buttons', { ...base, buttons: [{ title: '1' }, { title: '2' }, { title: '3' }] }));
  await chrome.notifications.getAll();
  await clearAll();
});

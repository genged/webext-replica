import { defineCase } from '../../harness/case.js';

const ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/**
 * A notification's image URLs (iconUrl, imageUrl, appIconMaskUrl, a button's iconUrl): a file
 * in the extension, an image on the web, a file that isn't there and one that isn't an image, on create and on update.
 */
export default defineCase('notifications/image-urls', async (chrome, t) => {
  const c = chrome as any;
  const clearAll = () =>
    t.quiet(async () => {
      for (const id of Object.keys(await chrome.notifications.getAll())) await chrome.notifications.clear(id);
    });
  await clearAll();
  t.listen(chrome.notifications.onClosed);
  const base = { type: 'basic', iconUrl: ICON, title: 'Images', message: 'm' };
  const create = async (id: string, options: unknown) => {
    await t.attempt(() => c.notifications.create(id, options));
    await chrome.notifications.getAll();
  };
  const update = async (id: string, options: unknown) => {
    await t.attempt(() => c.notifications.update(id, options));
    await chrome.notifications.getAll();
  };
  // Files in the extension.
  await create('files', { ...base, type: 'image', iconUrl: 'icon.png', imageUrl: '/icon.png', appIconMaskUrl: 'icon.png', buttons: [{ title: 'b', iconUrl: 'icon.png' }] });
  await create('absolute', { ...base, iconUrl: chrome.runtime.getURL('icon.png') });
  await create('web', { ...base, iconUrl: t.url('images.test', '/icon.png') }); // the recorder serves a PNG there
  await create('other-data', { ...base, iconUrl: 'data:text/plain,hello' });
  await clearAll();
  // A file that isn't there, in each place.
  await create('no-icon', { ...base, iconUrl: 'missing.png' });
  await create('no-image', { ...base, type: 'image', imageUrl: 'missing.png' });
  await create('no-mask', { ...base, appIconMaskUrl: 'missing.png' });
  await create('no-button-icon', { ...base, buttons: [{ title: 'b', iconUrl: 'missing.png' }] });
  await create('not-an-image', { ...base, iconUrl: 'page.html' });
  await create('empty', { ...base, iconUrl: '' });
  await clearAll();
  // The same on update.
  await chrome.notifications.create('n', base as any);
  await update('n', { iconUrl: 'icon.png', appIconMaskUrl: 'icon.png', buttons: [{ title: 'b', iconUrl: 'icon.png' }] });
  await update('n', { type: 'image', imageUrl: 'icon.png' });
  await update('n', { iconUrl: 'missing.png' });
  await update('n', { imageUrl: 'missing.png' });
  await update('n', { appIconMaskUrl: 'missing.png' });
  await update('n', { buttons: [{ title: 'b', iconUrl: 'missing.png' }] });
  await update('n', { iconUrl: 'page.html' });
  await update('n', { title: 'still here' });
  await update('missing', { iconUrl: 'missing.png' });
  await clearAll();
});

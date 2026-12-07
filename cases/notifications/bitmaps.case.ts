import { defineCase } from '../../harness/case.js';

const ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/**
 * A notification's bitmaps (iconBitmap, imageBitmap, appIconMaskBitmap, a button's
 * iconBitmap) from the service worker, on create and on update: with their data as an
 * ArrayBuffer or a typed array, without data, with the URL of the same image beside them,
 * and the shapes the bindings refuse.
 */
export default defineCase('notifications/bitmaps', async (chrome, t) => {
  const c = chrome as any;
  const clearAll = () =>
    t.quiet(async () => {
      for (const id of Object.keys(await chrome.notifications.getAll())) await chrome.notifications.clear(id);
    });
  await clearAll();
  t.listen(chrome.notifications.onClosed);
  const bm = (w: number, h: number, n = w * h * 4) => ({ width: w, height: h, data: new ArrayBuffer(n) });
  const noData = { width: 1, height: 1 };
  const base = { type: 'basic', iconUrl: ICON, title: 'Bitmaps', message: 'm' };
  const create = async (id: string, options: unknown) => {
    await t.attempt(() => c.notifications.create(id, options));
    await chrome.notifications.getAll();
  };
  const update = async (id: string, options: unknown) => {
    await t.attempt(() => c.notifications.update(id, options));
    await chrome.notifications.getAll();
  };
  const { iconUrl: _, ...noIcon } = base;

  // With data, in each place.
  await create('icon', { ...noIcon, iconBitmap: bm(2, 2) });
  await create('icon-view', { ...noIcon, iconBitmap: { width: 1, height: 1, data: new Uint8ClampedArray(4) } });
  await create('icon-dataview', { ...noIcon, iconBitmap: { width: 1, height: 1, data: new DataView(new ArrayBuffer(4)) } });
  await create('icon-wrong-size', { ...noIcon, iconBitmap: bm(2, 2, 3) });
  await create('icon-empty', { ...noIcon, iconBitmap: bm(0, 0) });
  await create('icon-large', { ...noIcon, iconBitmap: bm(500, 500) });
  await create('image', { ...base, type: 'image', imageBitmap: bm(2, 2) });
  await create('mask', { ...base, appIconMaskBitmap: bm(2, 2) });
  await create('button', { ...base, buttons: [{ title: 'b', iconBitmap: bm(2, 2) }] });
  await create('image-on-basic', { ...base, imageBitmap: bm(2, 2) });
  await create('icon-empty-url', { ...base, iconUrl: '', iconBitmap: bm(2, 2) });
  // Without data.
  await create('icon-no-data', { ...noIcon, iconBitmap: noData });
  await create('image-no-data', { ...base, type: 'image', imageBitmap: noData });
  await create('mask-no-data', { ...base, appIconMaskBitmap: noData });
  await create('button-no-data', { ...base, buttons: [{ title: 'b', iconBitmap: noData }] });
  // Beside the URL of the same image.
  await create('icon-and-url', { ...base, iconBitmap: bm(2, 2, 3) });
  await create('image-and-url', { ...base, type: 'image', imageUrl: ICON, imageBitmap: bm(2, 2) });
  await create('mask-and-url', { ...base, appIconMaskUrl: ICON, appIconMaskBitmap: bm(2, 2) });
  await create('button-and-url', { ...base, buttons: [{ title: 'b', iconUrl: ICON, iconBitmap: bm(2, 2) }] });
  await create('icon-no-data-and-url', { ...base, iconBitmap: noData });
  await create('mask-no-data-and-url', { ...base, appIconMaskUrl: ICON, appIconMaskBitmap: noData });
  await create('missing-url', { ...base, iconUrl: 'missing.png', iconBitmap: bm(2, 2) });
  await clearAll();
  // What the bindings refuse. An ImageData seen from the service worker has its data as its
  // only own property, so it looks like this.
  await create('imagedata', { ...noIcon, iconBitmap: { data: new Uint8ClampedArray(16) } });
  await create('array', { ...noIcon, iconBitmap: { width: 1, height: 1, data: [0, 0, 0, 0] } });
  await create('no-width', { ...noIcon, iconBitmap: { height: 1, data: new ArrayBuffer(4) } });
  await create('fraction', { ...noIcon, iconBitmap: { width: 1.5, height: 1, data: new ArrayBuffer(4) } });
  await create('string', { ...noIcon, iconBitmap: { width: '1', height: 1, data: new ArrayBuffer(4) } });
  await create('extra', { ...noIcon, iconBitmap: { width: 1, height: 1, data: new ArrayBuffer(4), colorSpace: 'srgb' } });
  await create('image-array', { ...base, type: 'image', imageBitmap: { width: 1, height: 1, data: [0, 0, 0, 0] } });
  await create('mask-no-height', { ...base, appIconMaskBitmap: { width: 1 } });
  await create('button-string', { ...base, buttons: [{ title: 'b', iconBitmap: 'icon.png' }] });

  // The same on update.
  await chrome.notifications.create('n', base as any);
  await update('n', { iconBitmap: bm(2, 2) });
  await update('n', { iconBitmap: { width: 1, height: 1, data: new Uint8Array(4) } });
  await update('n', { imageBitmap: bm(2, 2) });
  await update('n', { type: 'image', imageBitmap: bm(2, 2) });
  await update('n', { appIconMaskBitmap: bm(2, 2) });
  await update('n', { buttons: [{ title: 'b', iconBitmap: bm(2, 2) }] });
  await update('n', { title: 'still', iconBitmap: bm(2, 2) });
  await update('n', { iconBitmap: noData });
  await update('n', { imageBitmap: noData });
  await update('n', { type: 'image', imageBitmap: noData });
  await update('n', { appIconMaskBitmap: noData });
  await update('n', { buttons: [{ title: 'b', iconBitmap: noData }] });
  await update('n', { iconUrl: ICON, iconBitmap: bm(2, 2, 3) });
  await update('n', { iconUrl: ICON, iconBitmap: noData });
  await update('n', { buttons: [{ title: 'b', iconUrl: ICON, iconBitmap: noData }] });
  await update('n', { iconBitmap: { width: 1, height: 1, data: [0, 0, 0, 0] } });
  await update('n', { title: 'still here' });
  await update('missing', { iconBitmap: bm(2, 2) });
  await update('missing', { iconBitmap: noData });
  await clearAll();
});

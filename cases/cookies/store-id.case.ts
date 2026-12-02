import { defineCase } from '../../harness/case.js';

/** storeId on cookies.get/getAll/set/remove: the regular store '0', incognito's '1', and unknown IDs. */
export default defineCase('cookies/store-id', async (chrome, t) => {
  const c = chrome.cookies as any;
  const url = t.url('store.test');
  const wipe = () =>
    t.quiet(async () => {
      for (const k of await chrome.cookies.getAll({ domain: 'store.test' })) await chrome.cookies.remove({ url, name: k.name });
    });
  await wipe();
  t.listen(chrome.cookies.onChanged);
  await chrome.cookies.getAllCookieStores();
  await t.attempt(() => c.set({ url, name: 's', value: 'none' }));
  for (const storeId of ['0', '1', 'nope', '']) {
    await t.attempt(() => c.set({ url, name: 's', value: `in-${storeId}`, storeId }));
    await t.attempt(() => c.get({ url, name: 's', storeId }));
    await t.attempt(() => c.getAll({ url, storeId }));
    await t.attempt(() => c.getAll({ storeId, name: 's' }));
  }
  await t.attempt(() => c.set({ url, name: 's', value: 'num', storeId: 0 }));
  for (const storeId of ['1', 'nope', '', '0']) {
    await t.attempt(() => c.remove({ url, name: 's', storeId }));
    await t.attempt(() => c.remove({ url, name: 'missing', storeId }));
  }
  // Which error wins: the URL's, the store's or the partition key's?
  const badKey = { topLevelSite: 'not a site' };
  for (const fn of ['set', 'get', 'getAll', 'remove']) {
    await t.attempt(() => c[fn]({ url: 'not a url', name: 's', storeId: 'nope', partitionKey: badKey }));
    await t.attempt(() => c[fn]({ url, name: 's', storeId: 'nope', partitionKey: badKey }));
    await t.attempt(() => c[fn]({ url: 'not a url', name: 's', partitionKey: badKey }));
  }
  await t.attempt(() => c.getAll({ url }));
  await wipe();
}, { ordering: { perTab: [] } });

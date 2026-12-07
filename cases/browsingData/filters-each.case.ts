import { defineCase } from '../../harness/case.js';

/**
 * Every remove* function with each filter of RemovalOptions: whether it accepts `since`, each
 * `originTypes`, `origins` and `excludeOrigins`, and the same through remove() with each data
 * type. Nothing is seeded: what the filters remove is browsingData/filters-effects.
 */
export default defineCase('browsingData/filters-each', async (chrome, t) => {
  await t.quiet(async () => {
    await chrome.browsingData.remove({}, { cookies: true, history: true, downloads: true });
    await chrome.downloads.erase({});
  });
  const origin = t.url('bdf.test').slice(0, -1);
  const optionSets: chrome.browsingData.RemovalOptions[] = [
    { since: t.now() + 3600_000 },
    { originTypes: { unprotectedWeb: false, protectedWeb: true, extension: true } },
    { originTypes: { unprotectedWeb: true, protectedWeb: false, extension: false } },
    { origins: [origin] },
    { excludeOrigins: [origin] },
    { since: t.now() + 3600_000, originTypes: { protectedWeb: true }, origins: [origin] },
  ];
  const fns = ['removeAppcache', 'removeCache', 'removeCacheStorage', 'removeCookies', 'removeDownloads', 'removeFileSystems', 'removeFormData', 'removeHistory', 'removeIndexedDB', 'removeLocalStorage', 'removePasswords', 'removePluginData', 'removeServiceWorkers', 'removeWebSQL'] as const;
  for (const fn of fns) for (const o of optionSets) await t.attempt(() => (chrome.browsingData as any)[fn](o));

  const types = ['appcache', 'cache', 'cacheStorage', 'cookies', 'downloads', 'fileSystems', 'formData', 'history', 'indexedDB', 'localStorage', 'passwords', 'pluginData', 'serverBoundCertificates', 'serviceWorkers', 'webSQL'];
  for (const type of types) {
    await t.attempt(() => chrome.browsingData.remove({ since: t.now() + 3600_000 }, { [type]: true }));
    await t.attempt(() => chrome.browsingData.remove({ origins: [origin] }, { [type]: true }));
    await t.attempt(() => chrome.browsingData.remove({ excludeOrigins: [origin] }, { [type]: true }));
  }
  // A false data type doesn't count against filtering by origin?
  await t.attempt(() => chrome.browsingData.remove({ origins: [origin] }, { cookies: true, history: false }));
  await t.attempt(() => chrome.browsingData.remove({ origins: [origin] }, { history: false }));

  // What counts as an origin.
  for (const o of [`${origin}:8080`, `${origin}/path?q=1`, 'https://bdf.test', 'file:///tmp/x', 'chrome-extension://abcdefghijklmnopabcdefghijklmnop', 'about:blank', 'data:text/plain,x', 'http://', 'bdf.test', 'http://[::1]', 'http://127.0.0.1']) {
    await t.attempt(() => chrome.browsingData.removeCookies({ origins: [o] }));
    await t.attempt(() => chrome.browsingData.removeCookies({ excludeOrigins: [o] }));
  }
  // Validation of the other options.
  await t.attempt(() => chrome.browsingData.removeCookies({ since: -1 }));
  await t.attempt(() => chrome.browsingData.removeCookies({ since: 1.5 }));
  await t.attempt(() => chrome.browsingData.removeCookies({ originTypes: {} }));
  await t.attempt(() => chrome.browsingData.removeCookies({ originTypes: { bogus: true } as any }));
  await t.attempt(() => chrome.browsingData.removeCookies({ excludeOrigins: [] as any }));
  await t.attempt(() => chrome.browsingData.removeCookies({ bogus: 1 } as any));
});

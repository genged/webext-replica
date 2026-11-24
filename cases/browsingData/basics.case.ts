import { defineCase } from '../../harness/case.js';

/** chrome.browsingData: settings, and removing cookies, history and downloads, with their events. */
export default defineCase('browsingData/basics', async (chrome, t) => {
  // Start from a profile without cookies, history or downloads (earlier cases leave some).
  await t.quiet(async () => {
    await chrome.browsingData.remove({}, { cookies: true, history: true, downloads: true });
    await chrome.downloads.erase({});
  });
  for (const ev of [chrome.cookies.onChanged, chrome.downloads.onErased]) t.listen(ev);
  // One remove() clears cookies and history independently: whether a cookie's onChanged comes
  // before or after history.onVisitRemoved varies between runs, so history events are
  // collected on their own and recorded with each state snapshot.
  let historyEvents: unknown[] = [];
  chrome.history.onVisitRemoved.addListener((d) => void historyEvents.push(d));
  const settings = await chrome.browsingData.settings();
  t.record('settings since, minutes before now', Math.round((t.now() - settings.options.since!) / 60000));
  const seed = () =>
    t.quiet(async () => {
      for (const host of ['bd1.test', 'bd2.test']) await chrome.cookies.set({ url: t.url(host), name: 'k', value: host });
      await chrome.history.addUrl({ url: t.url('bd1.test') });
      await chrome.history.addUrl({ url: t.url('bd2.test') });
    });
  const state = async (label: string) => {
    await t.wait(300);
    t.record(label, await t.quiet(async () => ({
      cookies: (await chrome.cookies.getAll({})).map((c) => c.domain).sort(),
      history: (await chrome.history.search({ text: '', startTime: 0 })).map((h) => h.url).sort(),
      'history.onVisitRemoved': historyEvents,
    })));
    historyEvents = [];
  };

  await seed();
  await chrome.browsingData.removeCookies({});
  await state('after removeCookies');
  await chrome.browsingData.removeHistory({});
  await state('after removeHistory');

  await seed();
  await chrome.browsingData.removeCookies({ origins: [t.url('bd1.test').slice(0, -1)] });
  await state('after removeCookies for one origin');
  await chrome.browsingData.removeCookies({ excludeOrigins: [t.url('bd2.test').slice(0, -1)] });
  await chrome.browsingData.remove({}, { cookies: true });
  await state('after removing the rest');

  await seed();
  await chrome.browsingData.remove({ since: t.now() + 3600_000 }, { cookies: true, history: true });
  await state('since an hour from now');
  await chrome.browsingData.remove({ since: t.now() - 3600_000 }, { cookies: true, history: true });
  await state('since an hour ago');

  await t.attempt(() => chrome.browsingData.remove({ origins: [t.url('bd1.test').slice(0, -1)] }, { history: true }));
  await t.attempt(() => chrome.browsingData.removeHistory({ origins: [t.url('bd1.test').slice(0, -1)] }));
  await t.attempt(() => chrome.browsingData.removeCookies({ origins: [t.url('bd1.test').slice(0, -1)], excludeOrigins: [t.url('bd2.test').slice(0, -1)] }));
  await t.attempt(() => chrome.browsingData.removeCookies({ origins: ['not a url'] }));
  await t.attempt(() => chrome.browsingData.removeCookies({ origins: [] as any }));
  await t.attempt(() => chrome.browsingData.remove({}, {}));
  await t.attempt(() => chrome.browsingData.remove({}, { bogus: true } as any));
  await seed();
  await chrome.browsingData.remove({ originTypes: { extension: true } }, { cookies: true, history: true });
  await state('originTypes extension only');
  await chrome.browsingData.remove({ originTypes: { protectedWeb: true } }, { cookies: true, history: true });
  await state('originTypes protectedWeb only');
  await chrome.browsingData.remove({ originTypes: { unprotectedWeb: false } }, { cookies: true, history: true });
  await state('unprotectedWeb false');
  await chrome.browsingData.remove({}, { cookies: true, history: true });
  // Which cookies an origin covers: its subdomains and parent domain too?
  await t.quiet(async () => {
    for (const host of ['bd1.test', 'sub.bd1.test', 'deep.sub.bd1.test', 'bd2.test']) await chrome.cookies.set({ url: t.url(host), name: 'k', value: host });
    await chrome.cookies.set({ url: t.url('sub.bd1.test'), name: 'dom', value: 'domain cookie', domain: 'sub.bd1.test' });
  });
  await chrome.browsingData.removeCookies({ origins: [t.url('sub.bd1.test')] });
  await state('after removeCookies for http://sub.bd1.test/');
  await chrome.browsingData.removeCookies({ origins: ['https://bd2.test'] });
  await state('after removeCookies for https://bd2.test');
  await chrome.browsingData.remove({}, { cookies: true });

  // A cookie's creation time when it is overwritten: with a new value, and with the same one.
  await t.quiet(async () => {
    for (const name of ['changed', 'same', 'untouched']) await chrome.cookies.set({ url: t.url('bd1.test'), name, value: 'v1' });
  });
  await t.wait(1500);
  const mid = t.now();
  await t.wait(1500);
  await t.quiet(async () => {
    await chrome.cookies.set({ url: t.url('bd1.test'), name: 'changed', value: 'v2' });
    await chrome.cookies.set({ url: t.url('bd1.test'), name: 'same', value: 'v1' });
  });
  await chrome.browsingData.removeCookies({ since: mid });
  t.record('cookies left after removing those created since before the overwrites', (await t.quiet(() => chrome.cookies.getAll({ domain: 'bd1.test' }))).map((c) => c.name).sort());
  await chrome.browsingData.remove({}, { cookies: true });

  const id = await t.quiet(() => chrome.downloads.download({ url: t.url('bd.test', '/f.txt'), filename: 'replica-bd.txt', conflictAction: 'overwrite' as any }));
  await t.wait(1500);
  await chrome.browsingData.removeDownloads({});
  t.record('download after removeDownloads', (await t.quiet(() => chrome.downloads.search({ id }))).length);

  for (const fn of ['removeCache', 'removeCacheStorage', 'removeFileSystems', 'removeFormData', 'removeIndexedDB', 'removeLocalStorage', 'removePasswords', 'removeServiceWorkers', 'removeWebSQL', 'removePluginData', 'removeAppcache'] as const) {
    await t.attempt(() => (chrome.browsingData as any)[fn]({}));
  }
  await t.attempt(() => chrome.browsingData.remove({}, { cache: true, cacheStorage: true, fileSystems: true, formData: true, indexedDB: true, localStorage: true, passwords: true, serviceWorkers: true, webSQL: true }));
});

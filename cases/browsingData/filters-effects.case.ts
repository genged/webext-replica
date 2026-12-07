import { defineCase } from '../../harness/case.js';

/**
 * What `since`, `originTypes`, `origins` and `excludeOrigins` remove, read back from cookies,
 * history and downloads (the data an extension can seed and read). Which functions accept
 * which filters is browsingData/filters-each.
 */
export default defineCase('browsingData/filters-effects', async (chrome, t) => {
  await t.quiet(async () => {
    await chrome.browsingData.remove({}, { cookies: true, history: true, downloads: true });
    await chrome.downloads.erase({});
  });
  const origin = (host: string) => t.url(host).slice(0, -1);
  const cookies = async (label: string) =>
    t.record(label, (await t.quiet(() => chrome.cookies.getAll({}))).map((c) => `${c.domain} ${c.name}`).sort());
  const history = async (label: string) =>
    t.record(label, (await t.quiet(() => chrome.history.search({ text: '', startTime: 0 }))).map((h) => h.url).sort());
  const downloads = async (label: string) =>
    t.record(label, (await t.quiet(() => chrome.downloads.search({}))).map((d) => d.filename.split('/').pop()).sort());
  const seedCookies = (hosts = ['bde1.test', 'bde2.test', 'bde3.test'], name = 'k') =>
    t.quiet(async () => {
      for (const host of hosts) await chrome.cookies.set({ url: t.url(host), name, value: host });
    });

  // originTypes on cookies: every combination not in browsingData/basics.
  for (const originTypes of [{}, { unprotectedWeb: true, protectedWeb: true, extension: true }, { unprotectedWeb: true, extension: false }, { protectedWeb: true, extension: true }]) {
    await seedCookies();
    await chrome.browsingData.removeCookies({ originTypes });
    await cookies(`cookies after removeCookies with originTypes ${JSON.stringify(originTypes)}`);
  }
  await t.quiet(() => chrome.browsingData.removeCookies({}));

  // since together with origins and excludeOrigins: old cookies on every host, then new ones.
  await seedCookies(['bde1.test', 'bde2.test', 'bde3.test'], 'old');
  await t.wait(1500);
  const mid = t.now();
  await t.wait(1500);
  await seedCookies(['bde1.test', 'bde2.test', 'bde3.test'], 'new');
  await chrome.browsingData.removeCookies({ since: mid, origins: [origin('bde1.test')] });
  await cookies('after removeCookies since mid for bde1');
  await chrome.browsingData.remove({ since: mid, excludeOrigins: [origin('bde3.test')] }, { cookies: true, appcache: true, pluginData: true, serverBoundCertificates: true });
  await cookies('after remove since mid, all but bde3, with deprecated types');
  await chrome.browsingData.remove({ origins: [`${origin('bde2.test')}:8080/some/path`] }, { cookies: true, passwords: true, cache: true });
  await cookies('after remove for bde2 with a port and path, with passwords and cache');
  await chrome.browsingData.removeCookies({ excludeOrigins: ['file:///tmp/x', origin('bde3.test')] });
  await cookies('after removeCookies excluding a file origin and bde3');
  await chrome.browsingData.removeCookies({ origins: ['file:///tmp/x'] });
  await cookies('after removeCookies for a file origin');
  await chrome.browsingData.removeCookies({ originTypes: { protectedWeb: true }, origins: [origin('bde3.test')] });
  await cookies('after removeCookies for bde3, protectedWeb only');
  await chrome.browsingData.removeCookies({ originTypes: { unprotectedWeb: true }, excludeOrigins: [origin('bde1.test')] });
  await cookies('after removeCookies unprotectedWeb, all but bde1');
  await t.quiet(() => chrome.browsingData.removeCookies({}));

  // History: since, and originTypes (which basics shows history ignores without since).
  await t.quiet(async () => {
    await chrome.history.addUrl({ url: t.url('bde1.test') });
    await chrome.history.addUrl({ url: t.url('bde2.test') });
  });
  await t.wait(1500);
  const histMid = t.now();
  await t.wait(1500);
  await t.quiet(async () => {
    await chrome.history.addUrl({ url: t.url('bde2.test', '/again') });
    await chrome.history.addUrl({ url: t.url('bde3.test') });
  });
  await chrome.browsingData.removeHistory({ since: histMid, originTypes: { extension: true } });
  await history('history after removeHistory since mid, extension only');
  await chrome.browsingData.removeHistory({ originTypes: {} });
  await history('history after removeHistory with no originTypes');

  // Downloads: since and originTypes.
  const download = (name: string) =>
    t.quiet(() => chrome.downloads.download({ url: t.url('bde.test', '/f.txt'), filename: `replica-${name}.txt`, conflictAction: 'overwrite' as any }));
  await download('bde-old');
  await t.wait(1500);
  const dlMid = t.now();
  await t.wait(1500);
  await download('bde-new');
  await t.wait(1000);
  await chrome.browsingData.removeDownloads({ since: t.now() + 3600_000 });
  await downloads('downloads after removeDownloads since an hour from now');
  await chrome.browsingData.removeDownloads({ since: dlMid, originTypes: { protectedWeb: true } });
  await downloads('downloads after removeDownloads since mid, protectedWeb only');
  await chrome.browsingData.remove({ since: dlMid, originTypes: { unprotectedWeb: true, protectedWeb: false, extension: false } }, { downloads: true });
  await downloads('downloads after remove since mid, unprotectedWeb only');
  await chrome.browsingData.removeDownloads({ originTypes: {} });
  await downloads('downloads after removeDownloads with no originTypes');
  await chrome.browsingData.removeDownloads({});
  await downloads('downloads after removeDownloads');
});

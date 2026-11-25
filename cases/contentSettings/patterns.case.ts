import { defineCase } from '../../harness/case.js';

/** contentSettings patterns: what parses, and which of two matching rules wins. */
export default defineCase('contentSettings/patterns', async (chrome, t) => {
  const img = (chrome.contentSettings as any).images;
  await t.quiet(() => img.clear({}));
  for (const p of [
    'ftp://a.test/*', 'https:///*', 'https://a.*.test/*', 'https://*a.test/*', 'https://a.test:abc/*', 'https://a.test:99999/*', 'https://a.test',
    'https://a.test/', 'chrome://settings/*', 'chrome-extension://abc/*', 'file:///*', 'file:///tmp/*', 'ws://a.test/*', '*://a.test/*',
    'https://*/*', 'https://1.2.3.4/*', 'https://[::1]/*', 'HTTPS://A.TEST/*', '<all_urls>', '',
  ]) {
    await t.attempt(() => img.set({ primaryPattern: p, setting: 'block' }));
    await t.quiet(() => img.clear({}));
  }
  // Which of two matching rules wins for https://a.test/ (each pair set in both orders).
  const pairs: Array<[string, string]> = [
    ['*://a.test/*', 'https://*.a.test/*'],
    ['https://a.test:443/*', 'https://a.test/*'],
    ['*://a.test/*', 'https://a.test/*'],
    ['https://*/*', 'https://*.test/*'],
    ['<all_urls>', '*://*/*'],
    ['https://*.a.test/*', 'https://*.test/*'],
  ];
  for (const [x, y] of pairs) {
    for (const [first, second] of [[x, y], [y, x]]) {
      await t.quiet(async () => {
        await img.clear({});
        await img.set({ primaryPattern: first, setting: 'allow' });
        await img.set({ primaryPattern: second, setting: 'block' });
      });
      const r: any = await t.quiet(() => img.get({ primaryUrl: 'https://a.test/' }));
      t.record(`${first} then ${second}`, r.setting === 'allow' ? first : second);
    }
  }
  // Ports: a rule without a port, for other ports; a rule on 443 for the default port.
  await t.quiet(async () => {
    await img.clear({});
    await img.set({ primaryPattern: 'https://a.test/*', setting: 'block' });
  });
  await img.get({ primaryUrl: 'https://a.test:8443/' });
  await img.get({ primaryUrl: 'https://sub.a.test/' });
  await t.quiet(async () => {
    await img.clear({});
    await img.set({ primaryPattern: 'https://*.a.test/*', setting: 'block' });
  });
  await img.get({ primaryUrl: 'https://a.test/' });
  await img.get({ primaryUrl: 'https://x.y.a.test/' });
  await img.get({ primaryUrl: 'https://ba.test/' });
  await t.quiet(async () => {
    await img.clear({});
    await img.set({ primaryPattern: 'http://a.test:80/*', setting: 'block' });
  });
  await img.get({ primaryUrl: 'http://a.test/' });
  await img.get({ primaryUrl: 'http://a.test:8080/' });
  await t.quiet(() => img.clear({}));
});

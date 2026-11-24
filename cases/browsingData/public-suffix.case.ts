import { defineCase } from '../../harness/case.js';

/** Which cookies an origin's site covers under a multi-label suffix (co.uk) and a private one (github.io). */
export default defineCase('browsingData/public-suffix', async (chrome, t) => {
  const hosts = ['a.co.uk', 'sub.a.co.uk', 'b.co.uk', 'alice.github.io', 'x.alice.github.io', 'bob.github.io'];
  const seed = () =>
    t.quiet(async () => {
      for (const h of hosts) await chrome.cookies.set({ url: t.url(h), name: 'ps', value: h });
    });
  const left = async (label: string) =>
    t.record(label, (await t.quiet(() => chrome.cookies.getAll({ name: 'ps' }))).map((c) => c.domain).sort());
  await t.quiet(() => chrome.browsingData.removeCookies({}));
  await seed();
  await chrome.browsingData.removeCookies({ origins: ['http://sub.a.co.uk'] });
  await left('after removing http://sub.a.co.uk');
  await chrome.browsingData.removeCookies({ origins: ['http://x.alice.github.io'] });
  await left('after removing http://x.alice.github.io');
  await chrome.browsingData.removeCookies({ excludeOrigins: ['http://bob.github.io'] });
  await left('after removing all but http://bob.github.io');
  await chrome.browsingData.removeCookies({});
});

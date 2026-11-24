import { defineCase } from '../../harness/case.js';

/**
 * Cookies and the Public Suffix List: a domain cookie on a public suffix (co.uk is an ICANN
 * suffix, github.io a private one), and a tab's partition key site under each.
 */
export default defineCase('cookies/public-suffix', async (chrome, t) => {
  const set = (host: string, domain: string) => t.attempt(() => chrome.cookies.set({ url: t.url(host), name: 'ps', value: domain, domain }));
  await set('a.co.uk', 'co.uk');
  await set('a.co.uk', 'a.co.uk');
  await set('sub.a.co.uk', 'a.co.uk');
  await set('alice.github.io', 'github.io');
  await set('alice.github.io', 'alice.github.io');
  await set('x.alice.github.io', 'alice.github.io');
  await set('sub.bd1.test', 'test');
  await set('sub.bd1.test', 'bd1.test');
  const win = await t.createWindow({ host: 'sub.a.co.uk' });
  await t.createTabs(win.id!, 7, { hosts: ['x.alice.github.io', 'deep.sub.bd1.test', 'co.uk', 'example.com', 'www.example.com', 'a.b.example.org', 'localhost'] });
  for (const tab of await t.quiet(() => chrome.tabs.query({ windowId: win.id! }))) {
    t.record('tab', { host: new URL(tab.url!).hostname, status: tab.status, title: tab.title, url: tab.url });
    await t.attempt(() => chrome.cookies.getPartitionKey({ tabId: tab.id!, frameId: 0 }));
    await t.attempt(() => chrome.cookies.getPartitionKey({ tabId: tab.id! }));
  }
  await t.quiet(async () => {
    await chrome.windows.remove(win.id!);
    for (const c of await chrome.cookies.getAll({ name: 'ps' })) await chrome.cookies.remove({ url: `http://${c.domain.replace(/^\./, '')}${c.path}`, name: 'ps' });
  });
});

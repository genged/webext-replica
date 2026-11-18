import { defineCase } from '../../harness/case.js';

/** chrome.cookies: set/get/getAll/remove, onChanged causes, and errors. */
export default defineCase('cookies/basics', async (chrome, t) => {
  const c = chrome as any;
  const url = t.url('cookie.test');
  await t.quiet(async () => {
    for (const k of await chrome.cookies.getAll({ domain: 'cookie.test' })) await chrome.cookies.remove({ url, name: k.name });
  });
  t.listen(chrome.cookies.onChanged);
  await chrome.cookies.set({ url, name: 'a', value: '1' });
  await chrome.cookies.get({ url, name: 'a' });
  await chrome.cookies.set({ url, name: 'a', value: '2', path: '/' });
  const far = await chrome.cookies.set({ url, name: 'b', value: 'x', expirationDate: 4102444800, httpOnly: true, sameSite: 'lax' as any });
  t.record('expiry capped at days from now', Math.round((far!.expirationDate! - t.now() / 1000) / 86400));
  await chrome.cookies.set({ url: t.url('cookie.test', '/deep/page'), name: 'p', value: 'v', path: '/deep' });
  await chrome.cookies.set({ url, name: 'dom', value: 'd', domain: 'cookie.test' });
  await chrome.cookies.getAll({ domain: 'cookie.test' });
  await chrome.cookies.getAll({ url });
  await chrome.cookies.getAll({ url: t.url('cookie.test', '/deep/x') });
  await chrome.cookies.getAll({ name: 'a' });
  await chrome.cookies.get({ url, name: 'nope' });
  await chrome.cookies.remove({ url, name: 'a' });
  await chrome.cookies.remove({ url, name: 'a' });
  await chrome.cookies.set({ url, name: 'old', value: 'gone', expirationDate: 1000 });
  await chrome.cookies.getAllCookieStores();
  await t.attempt(() => chrome.cookies.set({ url: 'not a url', name: 'x', value: 'y' }));
  await t.attempt(() => chrome.cookies.set({ url: 'http://other.test/', name: 'x', value: 'y', domain: 'cookie.test' }));
  await t.attempt(() => c.cookies.get({ name: 'a' }));
  await t.attempt(() => chrome.cookies.set({ url: 'https://secure.test/', name: 's', value: '1', secure: true, sameSite: 'no_restriction' as any }));
  await t.quiet(async () => {
    for (const k of await chrome.cookies.getAll({ domain: 'cookie.test' })) await chrome.cookies.remove({ url: `http://cookie.test${k.path}`, name: k.name });
    await chrome.cookies.remove({ url: 'https://secure.test/', name: 's' });
  });
}, { ordering: { perTab: [] } });

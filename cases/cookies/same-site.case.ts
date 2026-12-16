import { defineCase } from '../../harness/case.js';

/** cookies.set's sameSite: every value, with and without Secure, overwriting, and bad values. */
export default defineCase('cookies/same-site', async (chrome, t) => {
  const c = chrome.cookies as any;
  const http = t.url('samesite.test');
  const https = 'https://samesite.test/';
  const wipe = () =>
    t.quiet(async () => {
      for (const k of await chrome.cookies.getAll({ domain: 'samesite.test' }))
        await chrome.cookies.remove({ url: `${k.secure ? 'https' : 'http'}://samesite.test${k.path}`, name: k.name });
    });
  await wipe();
  t.listen(chrome.cookies.onChanged);
  const set = (d: object) => t.attempt(() => c.set(d));
  await set({ url: http, name: 'omitted', value: '1' });
  for (const sameSite of ['unspecified', 'lax', 'strict', 'no_restriction']) {
    await set({ url: http, name: sameSite, value: '1', sameSite });
    await set({ url: https, name: `${sameSite}-secure`, value: '1', sameSite, secure: true });
  }
  // A secure URL alone doesn't make the cookie Secure.
  await set({ url: https, name: 'none-https', value: '1', sameSite: 'no_restriction' });
  await chrome.cookies.getAll({ domain: 'samesite.test' });
  await chrome.cookies.get({ url: http, name: 'strict' });
  // The same cookie again with another sameSite, and with none.
  await set({ url: http, name: 'strict', value: '1', sameSite: 'lax' });
  await set({ url: http, name: 'strict', value: '1' });
  await set({ url: http, name: 'strict', value: '1', sameSite: 'strict' });
  await set({ url: http, name: 'strict', value: '1', sameSite: 'no_restriction' });
  await chrome.cookies.get({ url: http, name: 'strict' });
  // Values the schema doesn't list.
  await set({ url: http, name: 'bad', value: '1', sameSite: 'none' });
  await set({ url: http, name: 'bad', value: '1', sameSite: 'Strict' });
  await set({ url: http, name: 'bad', value: '1', sameSite: '' });
  await set({ url: http, name: 'bad', value: '1', sameSite: 1 });
  await set({ url: http, name: 'null', value: '1', sameSite: null });
  await chrome.cookies.getAll({ domain: 'samesite.test' });
  await wipe();
}, { ordering: { perTab: [] } });

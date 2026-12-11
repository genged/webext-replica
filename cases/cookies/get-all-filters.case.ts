import { defineCase } from '../../harness/case.js';

/** cookies.getAll's path, secure and session filters, alone, combined with url/domain, and with bad types. */
export default defineCase('cookies/get-all-filters', async (chrome, t) => {
  const c = chrome.cookies as any;
  const http = t.url('filter.test');
  const https = 'https://filter.test/';
  const wipe = () =>
    t.quiet(async () => {
      for (const k of await chrome.cookies.getAll({ domain: 'filter.test' }))
        await chrome.cookies.remove({ url: `${k.secure ? 'https' : 'http'}://filter.test${k.path}`, name: k.name });
    });
  await wipe();
  await t.quiet(async () => {
    await chrome.cookies.set({ url: http, name: 'root', value: '1' });
    await chrome.cookies.set({ url: http, name: 'kept', value: '2', expirationDate: t.now() / 1000 + 3600 });
    await chrome.cookies.set({ url: t.url('filter.test', '/deep/page'), name: 'deep', value: '3', path: '/deep' });
    await chrome.cookies.set({ url: t.url('filter.test', '/deep/page'), name: 'slash', value: '4', path: '/deep/' });
    await chrome.cookies.set({ url: https, name: 'sec', value: '5', secure: true });
    await chrome.cookies.set({ url: https, name: 'secKept', value: '6', secure: true, expirationDate: t.now() / 1000 + 3600 });
  });
  const q = (d: object) => t.attempt(() => c.getAll(d));
  for (const path of ['/', '/deep', '/deep/', '/dee', '/deep/page', 'deep', '', '/nope'])
    await q({ domain: 'filter.test', path });
  await q({ url: t.url('filter.test', '/deep/x'), path: '/deep' });
  await q({ url: http, path: '/deep' });
  for (const secure of [true, false]) {
    await q({ domain: 'filter.test', secure });
    await q({ url: http, secure });
    await q({ url: https, secure });
  }
  for (const session of [true, false]) await q({ domain: 'filter.test', session });
  await q({ domain: 'filter.test', secure: true, session: false });
  await q({ domain: 'filter.test', path: '/', session: true });
  await q({ name: 'kept', session: false });
  await q({ domain: 'filter.test', secure: true, session: true });
  // Wrong types are schema errors; null is the same as leaving the filter out.
  await t.attempt(() => c.getAll({ path: 1 }));
  await t.attempt(() => c.getAll({ secure: 'yes' }));
  await t.attempt(() => c.getAll({ session: 1 }));
  await t.attempt(() => c.getAll({ secure: null }));
  await wipe();
}, { ordering: { perTab: [] } });

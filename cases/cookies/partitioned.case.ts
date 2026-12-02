import { defineCase } from '../../harness/case.js';

/**
 * Partitioned (CHIPS) cookies: one cookie name with and without a partition key, through
 * get, getAll, set and remove, with onChanged; then hasCrossSiteAncestor and odd keys.
 */
export default defineCase('cookies/partitioned', async (chrome, t) => {
  const c = chrome.cookies as any;
  const url = 'https://part.test/';
  const top = { topLevelSite: 'https://top.test' };
  const wipe = () =>
    t.quiet(async () => {
      for (const k of await c.getAll({ domain: 'part.test', partitionKey: {} })) {
        await c.remove({ url: `http${k.secure ? 's' : ''}://part.test${k.path}`, name: k.name, ...(k.partitionKey ? { partitionKey: k.partitionKey } : {}) });
      }
    });
  await wipe();
  t.listen(chrome.cookies.onChanged);

  // The same name three times: unpartitioned, and under two top-level sites.
  await t.attempt(() => c.set({ url, name: 'n', value: 'plain', secure: true }));
  await t.attempt(() => c.set({ url, name: 'n', value: 'top', secure: true, partitionKey: top }));
  await t.attempt(() => c.set({ url, name: 'n', value: 'other', secure: true, partitionKey: { topLevelSite: 'https://other.test' } }));

  await t.attempt(() => c.get({ url, name: 'n' }));
  await t.attempt(() => c.get({ url, name: 'n', partitionKey: top }));
  await t.attempt(() => c.get({ url, name: 'n', partitionKey: {} }));
  await t.attempt(() => c.get({ url, name: 'n', partitionKey: { topLevelSite: 'https://none.test' } }));

  await t.attempt(() => c.getAll({ url }));
  await t.attempt(() => c.getAll({ url, partitionKey: top }));
  await t.attempt(() => c.getAll({ url, partitionKey: {} }));
  await t.attempt(() => c.getAll({ domain: 'part.test', partitionKey: {} }));
  await t.attempt(() => c.getAll({ domain: 'part.test', partitionKey: top }));
  await t.attempt(() => c.getAll({ url, partitionKey: { topLevelSite: 'https://none.test' } }));
  await t.attempt(() => c.getAll({ url, partitionKey: { topLevelSite: '' } }));

  // Overwrites stay inside their partition.
  await t.attempt(() => c.set({ url, name: 'n', value: 'top2', secure: true, partitionKey: top }));
  await t.attempt(() => c.set({ url, name: 'n', value: 'plain2', secure: true }));
  await t.attempt(() => c.getAll({ url, partitionKey: {} }));

  // What a key may look like.
  await t.attempt(() => c.set({ url, name: 'sub', value: 'v', secure: true, partitionKey: { topLevelSite: 'https://www.sub.top.test/path?q#h' } }));
  await t.attempt(() => c.set({ url, name: 'port', value: 'v', secure: true, partitionKey: { topLevelSite: 'https://top.test:8443' } }));
  await t.attempt(() => c.set({ url, name: 'httpkey', value: 'v', secure: true, partitionKey: { topLevelSite: 'http://top.test' } }));
  await t.attempt(() => c.set({ url, name: 'insecure', value: 'v', partitionKey: top }));
  await t.attempt(() => c.set({ url: 'http://part.test/', name: 'httpurl', value: 'v', partitionKey: top }));
  await t.attempt(() => c.set({ url, name: 'dom', value: 'v', secure: true, domain: 'part.test', partitionKey: top }));
  await t.attempt(() => c.set({ url, name: 'bad', value: 'v', secure: true, partitionKey: { topLevelSite: 'not a site' } }));
  await t.attempt(() => c.set({ url, name: 'empty', value: 'v', secure: true, partitionKey: { topLevelSite: '' } }));
  await t.attempt(() => c.set({ url, name: 'nokey', value: 'v', secure: true, partitionKey: {} }));
  await t.attempt(() => c.get({ url, name: 'n', partitionKey: { topLevelSite: 'not a site' } }));
  await t.attempt(() => c.getAll({ url, partitionKey: { topLevelSite: 'not a site' } }));
  await t.attempt(() => c.getAll({ url, partitionKey: {} }));

  // hasCrossSiteAncestor.
  await t.attempt(() => c.set({ url, name: 'x', value: 'cross', secure: true, partitionKey: { ...top, hasCrossSiteAncestor: true } }));
  await t.attempt(() => c.set({ url, name: 'x', value: 'same', secure: true, partitionKey: { ...top, hasCrossSiteAncestor: false } }));
  await t.attempt(() => c.set({ url, name: 'self', value: 'first', secure: true, partitionKey: { topLevelSite: 'https://part.test' } }));
  await t.attempt(() => c.set({ url, name: 'self', value: 'first-false', secure: true, partitionKey: { topLevelSite: 'https://part.test', hasCrossSiteAncestor: false } }));
  await t.attempt(() => c.set({ url, name: 'self', value: 'aba', secure: true, partitionKey: { topLevelSite: 'https://part.test', hasCrossSiteAncestor: true } }));
  await t.attempt(() => c.set({ url, name: 'x', value: 'v', secure: true, partitionKey: { hasCrossSiteAncestor: true } }));
  await t.attempt(() => c.set({ url, name: 'x', value: 'v', secure: true, partitionKey: { hasCrossSiteAncestor: false } }));
  await t.attempt(() => c.get({ url, name: 'x', partitionKey: top }));
  await t.attempt(() => c.get({ url, name: 'x', partitionKey: { ...top, hasCrossSiteAncestor: true } }));
  await t.attempt(() => c.get({ url, name: 'x', partitionKey: { ...top, hasCrossSiteAncestor: false } }));
  await t.attempt(() => c.get({ url, name: 'self', partitionKey: { topLevelSite: 'https://part.test' } }));
  await t.attempt(() => c.get({ url, name: 'self', partitionKey: { topLevelSite: 'https://part.test', hasCrossSiteAncestor: true } }));
  await t.attempt(() => c.get({ url, name: 'x', partitionKey: { hasCrossSiteAncestor: true } }));
  await t.attempt(() => c.getAll({ url, partitionKey: top }));
  await t.attempt(() => c.getAll({ url, partitionKey: { ...top, hasCrossSiteAncestor: true } }));
  await t.attempt(() => c.getAll({ url, partitionKey: { ...top, hasCrossSiteAncestor: false } }));
  await t.attempt(() => c.getAll({ url, partitionKey: { topLevelSite: 'https://part.test' } }));
  await t.attempt(() => c.getAll({ url, partitionKey: { topLevelSite: 'https://part.test', hasCrossSiteAncestor: true } }));
  await t.attempt(() => c.getAll({ url, partitionKey: { hasCrossSiteAncestor: true } }));
  await t.attempt(() => c.getAll({ url, partitionKey: { hasCrossSiteAncestor: false } }));
  await t.attempt(() => c.getAll({ partitionKey: {} }));

  // get without a key never sees a partitioned cookie; a key without hasCrossSiteAncestor and an ABA-only cookie.
  await t.attempt(() => c.set({ url, name: 'only', value: 'part', secure: true, partitionKey: top }));
  await t.attempt(() => c.get({ url, name: 'only' }));
  await t.attempt(() => c.get({ url, name: 'only', partitionKey: { topLevelSite: '' } }));
  await t.attempt(() => c.set({ url, name: 'aba', value: 'aba', secure: true, partitionKey: { topLevelSite: 'https://part.test', hasCrossSiteAncestor: true } }));
  await t.attempt(() => c.get({ url, name: 'aba', partitionKey: { topLevelSite: 'https://part.test' } }));
  await t.attempt(() => c.get({ url, name: 'aba', partitionKey: { topLevelSite: 'https://part.test', hasCrossSiteAncestor: false } }));
  await t.attempt(() => c.getAll({ url, name: 'aba', partitionKey: { topLevelSite: 'https://part.test' } }));

  // A key that isn't a bare site, when reading and removing.
  const long = { topLevelSite: 'https://www.sub.top.test/path?q#h' };
  await t.attempt(() => c.get({ url, name: 'sub', partitionKey: long }));
  await t.attempt(() => c.getAll({ url, name: 'sub', partitionKey: long }));
  await t.attempt(() => c.remove({ url, name: 'sub', partitionKey: long }));
  await t.attempt(() => c.set({ url, name: 'suffix', value: 'v', secure: true, partitionKey: { topLevelSite: 'https://www.example.co.uk' } }));
  await t.attempt(() => c.set({ url, name: 'suffix', value: 'v2', secure: true, partitionKey: { topLevelSite: 'https://example.co.uk' } }));

  await t.attempt(() => c.get({ url, name: 'n', partitionKey: { topLevelSite: 'https://top.test/' } }));
  await t.attempt(() => c.get({ url, name: 'n', partitionKey: { topLevelSite: 'HTTPS://TOP.TEST' } }));
  await t.attempt(() => c.set({ url, name: 'slash', value: 'v', secure: true, partitionKey: { topLevelSite: 'https://top.test/' } }));
  // An empty topLevelSite with hasCrossSiteAncestor.
  const emptyCross = { topLevelSite: '', hasCrossSiteAncestor: true };
  await t.attempt(() => c.set({ url, name: 'ec', value: 'v', secure: true, partitionKey: emptyCross }));
  await t.attempt(() => c.get({ url, name: 'ec', partitionKey: emptyCross }));
  await t.attempt(() => c.getAll({ url, name: 'ec', partitionKey: emptyCross }));
  await t.attempt(() => c.remove({ url, name: 'ec', partitionKey: emptyCross }));
  const emptySame = { topLevelSite: '', hasCrossSiteAncestor: false };
  await t.attempt(() => c.set({ url, name: 'es', value: 'v', secure: true, partitionKey: emptySame }));
  await t.attempt(() => c.get({ url, name: 'es', partitionKey: emptySame }));
  await t.attempt(() => c.getAll({ url, name: 'es', partitionKey: emptySame }));
  await t.attempt(() => c.remove({ url, name: 'es', partitionKey: emptySame }));

  // An expired cookie overwrites inside its partition.
  await t.attempt(() => c.set({ url, name: 'n', value: 'gone', secure: true, expirationDate: 1000, partitionKey: { topLevelSite: 'https://other.test' } }));
  await t.attempt(() => c.getAll({ url, name: 'n', partitionKey: {} }));

  // remove. r1: unpartitioned set first, then partitioned. r2: the other order.
  const left = (name: string) => t.attempt(() => c.getAll({ url, name, partitionKey: {} }));
  await t.attempt(() => c.set({ url, name: 'r1', value: 'plain', secure: true }));
  await t.attempt(() => c.set({ url, name: 'r1', value: 'top', secure: true, partitionKey: top }));
  await t.attempt(() => c.remove({ url, name: 'r1', partitionKey: top }));
  await left('r1');
  await t.attempt(() => c.remove({ url, name: 'r1', partitionKey: top }));
  await left('r1');
  await t.attempt(() => c.set({ url, name: 'r2', value: 'top', secure: true, partitionKey: top }));
  await t.attempt(() => c.set({ url, name: 'r2', value: 'plain', secure: true }));
  await t.attempt(() => c.remove({ url, name: 'r2', partitionKey: top }));
  await left('r2');
  await t.attempt(() => c.remove({ url, name: 'r2', partitionKey: top }));
  await left('r2');
  // r3: only unpartitioned, removed with a key. r4: only partitioned, removed without one.
  await t.attempt(() => c.set({ url, name: 'r3', value: 'plain', secure: true }));
  await t.attempt(() => c.remove({ url, name: 'r3', partitionKey: { topLevelSite: 'https://none.test' } }));
  await left('r3');
  await t.attempt(() => c.set({ url, name: 'r4', value: 'top', secure: true, partitionKey: top }));
  await t.attempt(() => c.remove({ url, name: 'r4' }));
  await t.attempt(() => c.remove({ url, name: 'r4', partitionKey: {} }));
  await t.attempt(() => c.remove({ url, name: 'r4', partitionKey: { topLevelSite: '' } }));
  await t.attempt(() => c.remove({ url, name: 'r4', partitionKey: { topLevelSite: 'https://other.test' } }));
  await left('r4');
  await t.attempt(() => c.remove({ url, name: 'r4', partitionKey: { ...top, hasCrossSiteAncestor: false } }));
  await left('r4');
  await t.attempt(() => c.remove({ url, name: 'r4', partitionKey: { ...top, hasCrossSiteAncestor: true } }));
  await left('r4');
  await t.attempt(() => c.remove({ url, name: 'r4', partitionKey: { hasCrossSiteAncestor: true } }));
  // 'self' exists with and without a cross-site ancestor.
  await t.attempt(() => c.remove({ url, name: 'self', partitionKey: { topLevelSite: 'https://part.test' } }));
  await left('self');
  await t.attempt(() => c.set({ url, name: 'self', value: 'aba2', secure: true, partitionKey: { topLevelSite: 'https://part.test', hasCrossSiteAncestor: true } }));
  await t.attempt(() => c.remove({ url, name: 'self', partitionKey: { topLevelSite: 'https://part.test', hasCrossSiteAncestor: false } }));
  await left('self');
  await t.attempt(() => c.remove({ url, name: 'self', partitionKey: { topLevelSite: 'https://part.test', hasCrossSiteAncestor: true } }));
  await left('self');
  // One name on two paths, with and without a key: how many does one remove take?
  const deep = 'https://part.test/deep/page';
  for (const name of ['m1', 'm2']) {
    await t.attempt(() => c.set({ url, name, value: 'plain /', secure: true, path: '/' }));
    await t.attempt(() => c.set({ url: deep, name, value: 'plain /deep', secure: true, path: '/deep' }));
    await t.attempt(() => c.set({ url, name, value: 'top /', secure: true, path: '/', partitionKey: top }));
    await t.attempt(() => c.set({ url: deep, name, value: 'top /deep', secure: true, path: '/deep', partitionKey: top }));
  }
  await t.attempt(() => c.get({ url: deep, name: 'm1' }));
  await t.attempt(() => c.get({ url: deep, name: 'm1', partitionKey: top }));
  await t.attempt(() => c.remove({ url: deep, name: 'm1' }));
  await left('m1');
  await t.attempt(() => c.remove({ url: deep, name: 'm2', partitionKey: top }));
  await left('m2');
  await t.attempt(() => c.remove({ url, name: 'n', partitionKey: { topLevelSite: 'not a site' } }));
  await t.attempt(() => c.getAll({ url, partitionKey: {} }));
  await wipe();
}, { ordering: { perTab: [] } });

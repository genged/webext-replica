import { defineCase } from '../../harness/case.js';

/**
 * Host access requests from an extension whose manifest asks for one site only
 * (http://a.test/*), withheld by the user: a request for that site, for a site the manifest
 * doesn't name, and with a pattern outside the manifest.
 */
export default defineCase('permissions/host-access-minimal', async (chrome, t) => {
  const c = chrome as any;
  const mine = (await t.createWindow({ host: 'a.test' })).tabs![0].id!;
  const notMine = (await t.createWindow({ host: 'b.test' })).tabs![0].id!;
  const add = (request: unknown) => t.attempt(() => c.permissions.addHostAccessRequest(request));
  const remove = (request: unknown) => t.attempt(() => c.permissions.removeHostAccessRequest(request));
  await add({ tabId: mine }); // the extension has the site
  await add({ tabId: notMine });
  await remove({ tabId: notMine });
  await t.host({ op: 'siteAccess', access: 'ON_CLICK' });
  try {
    await add({ tabId: mine, pattern: 'http://b.test/*' });
    await add({ tabId: mine, pattern: '*://*/*' });
    await remove({ tabId: mine });
    await t.wait(1100);
    await add({ tabId: mine, pattern: 'http://a.test/*' });
    await t.wait(1100);
    await remove({ tabId: mine, pattern: 'http://a.test/*' });
    await add({ tabId: notMine });
    await remove({ tabId: notMine });
    await add({ tabId: notMine, pattern: 'http://b.test/*' });
    await add({ tabId: notMine, pattern: 'http://a.test/*' });
    await remove({ tabId: notMine });
  } finally {
    await t.host({ op: 'siteAccess', access: 'ON_ALL_SITES' });
  }
}, { extension: 'minimal' });

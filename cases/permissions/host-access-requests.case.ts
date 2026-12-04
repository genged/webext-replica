import { defineCase } from '../../harness/case.js';

/**
 * permissions.addHostAccessRequest / removeHostAccessRequest that succeed: the user has set
 * the extension's site access to "On click", so it has no access to the tab's site. Requests
 * are made and removed by tabId and by documentId, with and without a pattern.
 *
 * Chrome lets an extension change its request in a tab once a second ("due to rate
 * limiting"), so `add` and `remove` wait first; `addNow` and `removeNow` don't.
 */
export default defineCase('permissions/host-access-requests', async (chrome, t) => {
  const c = chrome as any;
  const win = await t.createWindow({ host: 'ask.test' });
  const tabId = win.tabs![0].id!;
  const addNow = (request: unknown) => t.attempt(() => c.permissions.addHostAccessRequest(request));
  const removeNow = (request: unknown) => t.attempt(() => c.permissions.removeHostAccessRequest(request));
  const add = async (request: unknown) => (await t.wait(1100), addNow(request));
  const remove = async (request: unknown) => (await t.wait(1100), removeNow(request));
  await t.host({ op: 'siteAccess', access: 'ON_CLICK' });
  try {
    const frames = await t.quiet(() => chrome.webNavigation.getAllFrames({ tabId }));
    const documentId = frames![0].documentId;
    t.record('the tab has a document', typeof documentId);

    // By tabId.
    await add({ tabId });
    await add({ tabId }); // again
    await remove({ tabId });
    await remove({ tabId });
    // By documentId.
    await add({ documentId });
    await remove({ documentId });
    await remove({ documentId });
    // Added by one, removed by the other.
    await add({ documentId });
    await remove({ tabId });
    await add({ tabId });
    await remove({ documentId });
    // Both IDs.
    await add({ tabId, documentId });
    await remove({ tabId, documentId });
    // A pattern: removing with a pattern takes the same one.
    const pattern = 'http://ask.test/*';
    await add({ tabId, pattern });
    await remove({ tabId, pattern: 'http://other.test/*' });
    await remove({ tabId, pattern: '*://ask.test/*' });
    await remove({ tabId, pattern: 'http://ask.test/' });
    await remove({ tabId, pattern });
    await remove({ tabId, pattern });
    await add({ documentId, pattern });
    await remove({ documentId, pattern: 'http://other.test/*' });
    await remove({ documentId }); // no pattern removes any request
    // Added without a pattern, removed with one.
    await add({ tabId });
    await remove({ tabId, pattern });
    await remove({ tabId, pattern: '<all_urls>' });
    // Adding again changes the request's pattern.
    await add({ tabId, pattern: '*://ask.test/*' });
    await remove({ tabId, pattern });
    await remove({ tabId, pattern: '*://ask.test/*' });
    // A pattern that doesn't match the tab's site: accepted, but there is no request, and
    // one that was there is gone.
    await add({ tabId, pattern: 'http://other.test/*' });
    await remove({ tabId, pattern: 'http://other.test/*' });
    await add({ tabId });
    await add({ tabId, pattern: 'http://other.test/*' });
    await remove({ tabId });
    await add({ tabId, pattern: '<all_urls>' });
    await remove({ tabId, pattern: '<all_urls>' });
    // Not patterns.
    await add({ tabId, pattern: 'nope' });
    await remove({ tabId, pattern: 'nope' });
    await add({ tabId, pattern: '' });
    // IDs that name nothing.
    await add({ documentId: 'nope' });
    await add({ documentId: '0123456789ABCDEF0123456789ABCDEF' });
    await remove({ documentId: 'nope' });
    await add({ tabId: tabId + 1000 });
    // Twice within a second.
    await add({ tabId });
    await addNow({ tabId });
    await removeNow({ tabId });
    await removeNow({ tabId, pattern }); // not the request's pattern: that comes first
    await remove({ tabId });
    await addNow({ tabId });
    await removeNow({ documentId });
    await remove({ tabId });
    await removeNow({ tabId }); // nothing to remove: that comes first too
    // A request stays while the tab stays on the site, and ends when it leaves.
    await add({ tabId });
    await t.quiet(() => chrome.tabs.update(tabId, { url: t.url('ask.test', '/again') }));
    await t.waitForLoad(tabId);
    await remove({ tabId });
    await add({ tabId });
    await t.quiet(() => chrome.tabs.update(tabId, { url: t.url('elsewhere.test') }));
    await t.waitForLoad(tabId);
    await removeNow({ tabId });
    await addNow({ tabId }); // a new site: no waiting either
    // It ends when the user gives the extension the site.
    await t.host({ op: 'grantHost', origin: 'http://elsewhere.test/*' });
    await removeNow({ tabId });
    await addNow({ tabId });
  } finally {
    await t.host({ op: 'siteAccess', access: 'ON_ALL_SITES' });
  }
  await removeNow({ tabId });
  await addNow({ tabId });
});

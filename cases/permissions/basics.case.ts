import { defineCase } from '../../harness/case.js';

/** chrome.permissions from the service worker (no user gesture). */
export default defineCase('permissions/basics', async (chrome, t) => {
  const c = chrome as any;
  t.listen(chrome.permissions.onRemoved);
  t.listen(chrome.permissions.onAdded);
  await chrome.permissions.getAll();
  await chrome.permissions.contains({ permissions: ['tabs'] });
  await chrome.permissions.contains({ permissions: ['bookmarks'] });
  await chrome.permissions.contains({ origins: ['http://a.test/*'] });
  await t.attempt(() => chrome.permissions.request({ permissions: ['bookmarks'] }));
  await t.attempt(() => chrome.permissions.request({ permissions: ['tabs'] }));
  await t.attempt(() => chrome.permissions.remove({ permissions: ['tabs'] }));
  await t.attempt(() => chrome.permissions.remove({ permissions: ['bookmarks'] }));
  await t.attempt(() => c.permissions.contains({ permissions: ['notapermission'] }));
  await t.attempt(() => c.permissions.contains({ origins: ['not a pattern'] }));
  await t.attempt(() => c.permissions.contains('tabs'));
});

import { defineCase } from '../../harness/case.js';

/**
 * permissions.onRemoved and onAdded when the user changes the extension's site access on
 * chrome://extensions ("On click", then allowing one site, then "On all sites").
 */
export default defineCase('permissions/user-grant', async (chrome, t) => {
  t.listen(chrome.permissions.onAdded);
  t.listen(chrome.permissions.onRemoved);
  const site = { origins: ['http://a.test/*'] };
  await chrome.permissions.contains(site);
  await t.host({ op: 'siteAccess', access: 'ON_CLICK' });
  await chrome.permissions.contains(site);
  await chrome.permissions.getAll();
  await t.host({ op: 'grantHost', origin: 'http://a.test/*' });
  await chrome.permissions.contains(site);
  await t.attempt(() => chrome.permissions.remove(site));
  await chrome.permissions.contains(site);
  await t.host({ op: 'siteAccess', access: 'ON_ALL_SITES' });
  await chrome.permissions.contains(site);
  await chrome.permissions.getAll();
}, { extension: 'minimal' });

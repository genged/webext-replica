import { defineCase } from '../../harness/case.js';

/** chrome.management without the "management" permission: getSelf and permission warnings. */
export default defineCase('management/self-minimal', async (chrome, t) => {
  const c = chrome as any;
  await chrome.management.getSelf();
  t.record('gated', ['getAll', 'get', 'setEnabled', 'uninstall', 'onEnabled'].map((k) => typeof c.management[k]));
  const warn = (m: unknown) => t.attempt(() => chrome.management.getPermissionWarningsByManifest(JSON.stringify(m)));
  await warn({ manifest_version: 3, name: 'x', version: '1' });
  await warn({ manifest_version: 3, name: 'x', version: '1', permissions: ['tabs'] });
  await warn({ manifest_version: 3, name: 'x', version: '1', permissions: ['tabs', 'history', 'bookmarks', 'storage', 'alarms', 'management', 'downloads', 'topSites'] });
  await warn({ manifest_version: 3, name: 'x', version: '1', host_permissions: ['<all_urls>'] });
  await warn({ manifest_version: 3, name: 'x', version: '1', host_permissions: ['https://a.test/*'] });
  await warn({ manifest_version: 3, name: 'x', version: '1', host_permissions: ['https://a.test/*', 'https://b.test/*', 'https://*.c.test/*'] });
  await warn({ manifest_version: 3, name: 'x', version: '1', permissions: ['bogus'] });
  await warn({ name: 'x' });
  await t.attempt(() => chrome.management.getPermissionWarningsByManifest('not json'));
  await t.attempt(() => chrome.management.getPermissionWarningsByManifest('[]'));
}, { extension: 'minimal' });

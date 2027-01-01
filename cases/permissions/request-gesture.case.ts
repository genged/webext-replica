import { defineCase } from '../../harness/case.js';

/**
 * permissions.request from a real click, for what needs no prompt: what the extension already
 * has, and an optional permission without an install warning (alarms). permissions.remove of
 * that permission, of an optional site the user allowed on chrome://extensions, and of
 * required ones.
 */
export default defineCase('permissions/request-gesture', async (chrome, t) => {
  t.listen(chrome.permissions.onAdded);
  t.listen(chrome.permissions.onRemoved);
  const request = async (label: string, permissions: chrome.permissions.Permissions) =>
    t.record(label, await t.host({ op: 'gesture', call: 'permissions.request', args: [permissions] }));
  await request('request a required permission', { permissions: ['storage'] });
  await request('request a required site', { origins: ['http://a.test/*'] });
  await request('request both', { permissions: ['storage'], origins: ['http://a.test/*'] });
  await request('request an optional permission without a warning', { permissions: ['alarms'] });
  await chrome.permissions.contains({ permissions: ['alarms'] });
  await chrome.permissions.getAll();
  await request('request it again', { permissions: ['alarms'] });
  await chrome.permissions.remove({ permissions: ['alarms'] });
  await chrome.permissions.contains({ permissions: ['alarms'] });
  await chrome.permissions.remove({ permissions: ['alarms'] });
  await t.attempt(() => chrome.permissions.remove({ permissions: ['storage'] }));
  await t.attempt(() => chrome.permissions.remove({ origins: ['http://a.test/*'] }));
  await t.host({ op: 'grantHost', origin: 'http://opt.test/*' });
  await chrome.permissions.contains({ origins: ['http://opt.test/*'] });
  await chrome.permissions.remove({ origins: ['http://opt.test/*'] });
  await chrome.permissions.contains({ origins: ['http://opt.test/*'] });
  await chrome.permissions.getAll();
}, {
  extension: 'minimal',
  // Once granted, alarms stays in Object.keys(chrome) after permissions.remove: without a new
  // profile, runtime/namespaces-minimal sees it when it runs later in the same Chrome.
  freshProfile: true,
  coversOptions: { 'permissions.request': ['permissions.permissions', 'permissions.origins'] },
});

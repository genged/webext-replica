import { defineCase } from '../../harness/case.js';

/** storage.managed when an administrator sets, changes and removes the extension's policy. */
export default defineCase('storage/managed-policy', async (chrome, t) => {
  await t.quiet(() => t.host({ op: 'setPolicy', values: null }));
  t.listen(chrome.storage.onChanged);
  t.listen(chrome.storage.managed.onChanged);
  await chrome.storage.managed.get(null);
  await t.host({ op: 'setPolicy', values: { theme: 'dark', limit: 3, sites: ['a.test'] } });
  await chrome.storage.managed.get(null);
  await t.host({ op: 'setPolicy', values: { theme: 'light', limit: 3 } });
  await chrome.storage.managed.get('theme');
  await t.host({ op: 'setPolicy', values: { theme: 'light', limit: 'not a number' } });
  await chrome.storage.managed.get(null);
  await t.host({ op: 'setPolicy', values: null });
  await chrome.storage.managed.get(null);
});

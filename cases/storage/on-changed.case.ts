import { defineCase } from '../../harness/case.js';

export default defineCase('storage/on-changed', async (chrome, t) => {
  t.listen(chrome.storage.onChanged);
  t.listen(chrome.storage.local.onChanged);
  t.listen(chrome.storage.session.onChanged);
  await chrome.storage.local.set({ a: 1, b: 2 });
  await chrome.storage.local.set({ a: 1 });
  await chrome.storage.local.set({ a: { deep: 1 } });
  await chrome.storage.local.set({ a: { deep: 1 } });
  await chrome.storage.local.remove(['b', 'missing']);
  await chrome.storage.local.remove('missing');
  await chrome.storage.session.set({ s: 'x' });
  await chrome.storage.local.clear();
  await chrome.storage.local.clear();
});

import { defineCase } from '../../harness/case.js';

export default defineCase('storage/remove-clear', async (chrome) => {
  const s = chrome.storage.local;
  await s.set({ a: 1, b: 2, c: 3 });
  await s.remove('a');
  await s.get(null);
  await s.remove(['b', 'nope']);
  await s.get(null);
  await s.clear();
  await s.get(null);
});

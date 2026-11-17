import { defineCase } from '../../harness/case.js';

export default defineCase('storage/set-get', async (chrome) => {
  const s = chrome.storage.local;
  await s.set({ a: 1, b: 'two', c: [1, { d: true }], e: null, n: { x: { y: 1 } } });
  await s.get('a');
  await s.get(['a', 'b', 'missing']);
  await s.get({ a: 'default', z: 'default-z' });
  await s.get(null);
  await s.get();
  await s.get([]);
  await s.get({});
});

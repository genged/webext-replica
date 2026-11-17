import { defineCase } from '../../harness/case.js';

export default defineCase('storage/bytes-in-use', async (chrome) => {
  const s = chrome.storage.local;
  await s.getBytesInUse(null);
  await s.set({ a: 1, bb: 'hello', ccc: { x: [1, 2, 3] }, d: null, e: true });
  await s.getBytesInUse(null);
  await s.getBytesInUse('a');
  await s.getBytesInUse(['bb', 'ccc']);
  await s.getBytesInUse('missing');
  await chrome.storage.session.set({ k: 'v' });
  await chrome.storage.session.getBytesInUse(null);
  await chrome.storage.sync.set({ k: 'v' });
  await chrome.storage.sync.getBytesInUse(null);
});

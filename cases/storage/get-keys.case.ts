import { defineCase } from '../../harness/case.js';

export default defineCase('storage/get-keys', async (chrome) => {
  await chrome.storage.local.getKeys();
  await chrome.storage.local.set({ b: 1, a: 2, c: 3 });
  await chrome.storage.local.getKeys();
  await chrome.storage.local.get(null);
});

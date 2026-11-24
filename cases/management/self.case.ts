import { defineCase } from '../../harness/case.js';

/** chrome.management.getSelf for the full recorder extension (options page, many permissions). */
export default defineCase('management/self', async (chrome) => {
  await chrome.management.getSelf();
  await chrome.management.getPermissionWarningsById(chrome.runtime.id);
});

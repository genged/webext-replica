import { defineCase } from '../../harness/case.js';

/** What remains of chrome.extension in an MV3 service worker. */
export default defineCase('runtime/extension', async (chrome, t) => {
  const e = chrome.extension as any;
  t.record('inIncognitoContext', e.inIncognitoContext);
  t.record('ViewType', e.ViewType);
  await e.isAllowedFileSchemeAccess();
  await e.isAllowedIncognitoAccess();
  t.record('setUpdateUrlData', e.setUpdateUrlData('replica') ?? null);
  await t.attempt(() => e.setUpdateUrlData(5));
});

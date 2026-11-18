import { defineCase } from '../../harness/case.js';

/**
 * What an MV3 extension page (not the service worker) sees on chrome. Members absent here
 * and in the worker (runtime/namespaces) are gone from MV3 altogether: MV2-only APIs.
 */
export default defineCase('runtime/namespaces-page', async (chrome, t) => {
  await t.quiet(() => t.openPage());
  const surface = await t.quiet(() => chrome.runtime.sendMessage({ op: 'surface' }));
  t.record('page surface', surface);
});

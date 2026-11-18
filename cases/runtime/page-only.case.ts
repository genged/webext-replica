import { defineCase } from '../../harness/case.js';

/** What the members only MV3 extension pages have return there (runtime/namespaces-page). */
export default defineCase('runtime/page-only', async (chrome, t) => {
  await t.quiet(() => t.openPage());
  t.record('from the page', await t.quiet(() => chrome.runtime.sendMessage({ op: 'pageOnly' })));
}, { covers: ['extension.getViews', 'extension.getBackgroundPage', 'runtime.getBackgroundPage', 'runtime.getPackageDirectoryEntry'] });

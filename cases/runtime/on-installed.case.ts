import { defineCase } from '../../harness/case.js';

/** What runtime.onInstalled delivers when an unpacked extension is first loaded. */
export default defineCase('runtime/on-installed', async (_chrome, t) => {
  t.record('onInstalled details', await t.quiet(() => t.installed()));
}, { covers: ['runtime.onInstalled'] });

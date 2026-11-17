import { defineCase } from '../../harness/case.js';

/** Which chrome.* namespaces an extension with these permissions can see. */
export default defineCase('runtime/namespaces', async (chrome, t) => {
  t.record('chrome keys', Object.keys(chrome).sort());
  const c = chrome as any;
  t.record('nested', { devtools: typeof c.devtools, i18n: typeof c.i18n, extension: typeof c.extension, dom: typeof c.dom });
});

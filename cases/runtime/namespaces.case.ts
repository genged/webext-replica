import { defineCase } from '../../harness/case.js';

/** Which chrome.* namespaces an extension with these permissions can see, and their members. */
export default defineCase('runtime/namespaces', async (chrome, t) => {
  t.record('chrome keys', Object.keys(chrome).sort());
  const c = chrome as any;
  t.record('nested', { devtools: typeof c.devtools, i18n: typeof c.i18n, extension: typeof c.extension, dom: typeof c.dom });
  // Members a service worker sees in each namespace (MV2-only ones, like runtime.getBackgroundPage, are absent).
  const members: Record<string, string[]> = {};
  for (const ns of Object.keys(chrome).sort()) {
    const v = c[ns];
    if (v && typeof v === 'object') members[ns] = Object.keys(v).sort();
  }
  t.record('members', members);
});

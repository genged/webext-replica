import { defineCase } from '../../harness/case.js';

export default defineCase('runtime/manifest', async (chrome, t) => {
  chrome.runtime.getURL('/a/b.html');
  chrome.runtime.getURL('c.html');
  t.record('id', chrome.runtime.id);
  const info = await t.quiet(() => chrome.runtime.getPlatformInfo());
  t.record('platformInfo keys', Object.keys(info).sort());
  const m = chrome.runtime.getManifest();
  t.record('manifest_version', m.manifest_version);
  await chrome.tabs.getCurrent();
}, { covers: ['runtime.getPlatformInfo'] });

import { defineCase } from '../../harness/case.js';

/** scripting.registerContentScripts and friends: the registry, and injection into matching pages. */
export default defineCase('scripting/registered', async (chrome, t) => {
  await t.quiet(() => chrome.scripting.unregisterContentScripts());
  await chrome.scripting.getRegisteredContentScripts();
  await chrome.scripting.registerContentScripts([{ id: 'cs1', matches: ['http://reg.test/*'], js: ['content.js'] }]);
  await chrome.scripting.getRegisteredContentScripts();
  await t.attempt(() => chrome.scripting.registerContentScripts([{ id: 'cs1', matches: ['http://reg.test/*'], js: ['content.js'] }]));
  await t.attempt(() => chrome.scripting.registerContentScripts([{ id: 'nofiles', matches: ['http://reg.test/*'] } as any]));
  await t.attempt(() => chrome.scripting.registerContentScripts([{ id: '_bad', matches: ['http://reg.test/*'], js: ['content.js'] }]));
  await chrome.scripting.updateContentScripts([{ id: 'cs1', runAt: 'document_end' } as any]);
  await chrome.scripting.getRegisteredContentScripts({ ids: ['cs1'] });
  const win = await t.createWindow({ host: 'reg.test' });
  await t.wait(400);
  await t.attempt(() => chrome.tabs.sendMessage(win.tabs![0].id!, { op: 'echo', value: 'registered' }));
  await chrome.scripting.unregisterContentScripts({ ids: ['cs1'] });
  await t.attempt(() => chrome.scripting.unregisterContentScripts({ ids: ['cs1'] }));
  await chrome.scripting.getRegisteredContentScripts();
}, { covers: ['runtime.onMessage'] });

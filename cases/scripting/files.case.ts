import { defineCase } from '../../harness/case.js';

/** scripting.executeScript with files: the extension's content script, injected into a page that doesn't have it. */
export default defineCase('scripting/files', async (chrome, t) => {
  const win = await t.createWindow({ host: 'a.test' });
  const tabId = win.tabs![0].id!;
  await t.attempt(() => chrome.tabs.sendMessage(tabId, { op: 'echo', value: 'before' }));
  await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
  await chrome.tabs.sendMessage(tabId, { op: 'echo', value: 'after' });
  await chrome.scripting.executeScript({ target: { tabId }, func: () => 1 + 1, world: 'ISOLATED' });
  await t.attempt(() => chrome.scripting.executeScript({ target: { tabId }, files: ['content.js', 'missing.js'] }));
  await t.attempt(() => chrome.scripting.executeScript({ target: { tabId }, files: [] }));
});

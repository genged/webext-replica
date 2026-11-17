import { defineCase } from '../../harness/case.js';

/**
 * A content script messages the extension: the sender it arrives with. Then the tab
 * navigates away from a matching URL and back: the script goes away and comes back.
 */
export default defineCase('content/sender-and-navigation', async (chrome, t) => {
  const win = await t.createWindow({ host: 'cs.test' });
  const tabId = win.tabs![0].id!;
  await t.wait(300);
  await chrome.tabs.sendMessage(tabId, { op: 'askWorker' });
  await chrome.tabs.update(tabId, { url: t.url('plain.test') });
  await t.waitForLoad(tabId);
  await t.wait(300);
  await t.attempt(() => chrome.tabs.sendMessage(tabId, { op: 'echo', value: 'after leaving' }));
  await chrome.tabs.update(tabId, { url: t.url('cs.test', '/again') });
  await t.waitForLoad(tabId);
  await t.wait(300);
  await t.attempt(() => chrome.tabs.sendMessage(tabId, { op: 'echo', value: 'after coming back' }));
});

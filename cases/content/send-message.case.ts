import { defineCase } from '../../harness/case.js';

/** tabs.sendMessage to a tab with the manifest content script, and to tabs without one. */
export default defineCase('content/send-message', async (chrome, t) => {
  const win = await t.createWindow({ host: 'cs.test' });
  const [plain] = await t.createTabs(win.id!, 1, { hosts: ['plain.test'] });
  const tabId = win.tabs![0].id!;
  await t.wait(300); // content scripts run at document_idle, after load
  for (const op of ['echo', 'async', 'none', 'throw']) {
    await t.attempt(() => chrome.tabs.sendMessage(tabId, { op, value: op }));
  }
  await t.attempt(() => chrome.tabs.sendMessage(tabId, { op: 'echo', value: 'frame 0' }, { frameId: 0 }));
  // A frame that doesn't exist. Not a small number: early in a browser's life the tab's own
  // main frame can have that id inside Chrome, and then the message is answered.
  await t.attempt(() => chrome.tabs.sendMessage(tabId, { op: 'echo', value: 'no such frame' }, { frameId: 987654321 }));
  await t.attempt(() => chrome.tabs.sendMessage(plain.id!, { op: 'echo', value: 'no content script' }));
  await t.attempt(() => chrome.tabs.sendMessage(987654321, { op: 'echo' }));
  await t.attempt(() => (chrome.tabs.sendMessage as any)('x', {}));
}, { covers: ['runtime.onMessage'] });

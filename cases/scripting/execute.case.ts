import { defineCase } from '../../harness/case.js';

/** scripting.executeScript / insertCSS / removeCSS: results and errors (functions that don't touch the DOM). */
export default defineCase('scripting/execute', async (chrome, t) => {
  const c = chrome as any;
  const win = await t.createWindow({ host: 'page.test' });
  const tabId = win.tabs![0].id!;
  await chrome.scripting.executeScript({ target: { tabId }, func: (a: number, b: number) => a + b, args: [2, 3] });
  await chrome.scripting.executeScript({ target: { tabId }, func: () => ({ list: [1, 'two', null], nested: { ok: true } }) });
  await chrome.scripting.executeScript({ target: { tabId }, func: () => undefined });
  await chrome.scripting.executeScript({ target: { tabId }, func: async () => 'awaited' });
  await t.attempt(() => chrome.scripting.executeScript({ target: { tabId }, func: () => { throw new Error('boom'); } }));
  await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN' as any, func: () => 'main world' });
  await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: () => 1 });
  await t.attempt(() => chrome.scripting.executeScript({ target: { tabId: 987654321 }, func: () => 1 }));
  await t.attempt(() => chrome.scripting.executeScript({ target: { tabId }, func: () => 1, files: ['content.js'] } as any));
  await t.attempt(() => c.scripting.executeScript({ target: { tabId } }));
  await t.attempt(() => chrome.scripting.executeScript({ target: { tabId }, files: ['missing.js'] }));
  await t.attempt(() => chrome.scripting.executeScript({ target: { tabId, frameIds: [7] }, func: () => 1 }));
  await chrome.scripting.insertCSS({ target: { tabId }, css: 'body { color: red }' });
  await chrome.scripting.removeCSS({ target: { tabId }, css: 'body { color: red }' });
  await t.attempt(() => c.scripting.insertCSS({ target: { tabId } }));
  const ntp = await t.quiet(() => chrome.tabs.create({ windowId: win.id, active: false }));
  await t.waitForLoad(ntp.id!);
  await t.attempt(() => chrome.scripting.executeScript({ target: { tabId: ntp.id! }, func: () => 1 }));
});

import { defineCase } from '../../harness/case.js';

/** webRequest.onAuthRequired answering a 401 with credentials (asyncBlocking, webRequestAuthProvider). */
export default defineCase('webRequest/auth', async (chrome, t) => {
  const win = await t.createWindow();
  const filter = { urls: ['http://auth.test/*'], types: ['main_frame' as chrome.webRequest.ResourceType] };
  t.listen(chrome.webRequest.onAuthRequired as any, filter);
  t.listen(chrome.webRequest.onCompleted as any, filter);
  const answer = (_d: unknown, callback?: (r: unknown) => void) => callback?.({ authCredentials: { username: 'ada', password: 'secret' } });
  (chrome.webRequest.onAuthRequired as any).addListener(answer, filter, ['asyncBlocking']);
  const tab = await chrome.tabs.create({ windowId: win.id, url: t.url('auth.test'), active: false });
  await t.waitForLoad(tab.id!);
  await chrome.tabs.get(tab.id!);
  chrome.webRequest.onAuthRequired.removeListener(answer as any);
});

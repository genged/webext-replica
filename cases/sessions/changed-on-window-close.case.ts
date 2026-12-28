import { defineCase } from '../../harness/case.js';

/**
 * sessions.onChanged when a window closes: its order against tabs.onRemoved and
 * windows.onRemoved, and which windows fire it (one web tab, a popup, an extension page, a
 * data: page). sessions/get-devices has the window with only a New Tab page.
 */
export default defineCase('sessions/changed-on-window-close', async (chrome, t) => {
  const open = async (opts: chrome.windows.CreateData) => {
    const w = await t.quiet(() => chrome.windows.create(opts));
    await t.waitForLoad(w!.tabs![0].id!);
    return w!.id!;
  };
  const web = await t.createWindow({ host: 'keep.test' });
  await t.createTabs(web.id!, 1, { hosts: ['other.test'] });
  const one = await open({ url: t.url('one.test') });
  const popup = await open({ url: t.url('popup.test'), type: 'popup' });
  const extension = await open({ url: chrome.runtime.getURL('page.html') });
  const data = await open({ url: 'data:text/html,hi' });
  await t.wait(300);

  t.listen(chrome.sessions.onChanged);
  t.listen(chrome.tabs.onRemoved);
  t.listen(chrome.windows.onRemoved);
  for (const id of [web.id!, one, popup, extension, data]) {
    await chrome.windows.remove(id);
    await t.wait(300);
  }
});

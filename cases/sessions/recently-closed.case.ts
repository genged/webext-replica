import { defineCase } from '../../harness/case.js';

/** chrome.sessions: recently closed tabs and windows, restore, devices. */
export default defineCase('sessions/recently-closed', async (chrome, t) => {
  const win = await t.createWindow({ host: 'keep.test' });
  const tab = await chrome.tabs.create({ windowId: win.id, url: t.url('closed.test'), active: false });
  await t.waitForLoad(tab.id!);
  t.listen(chrome.sessions.onChanged);
  await chrome.tabs.remove(tab.id!);
  await t.wait(300);
  const recent = await chrome.sessions.getRecentlyClosed({ maxResults: 1 });
  await chrome.sessions.restore(recent[0].tab!.sessionId);
  await t.wait(500);
  await chrome.tabs.query({ windowId: win.id });
  await t.attempt(() => chrome.sessions.restore('nope'));
  await chrome.sessions.getDevices();
  t.record('MAX_SESSION_RESULTS', chrome.sessions.MAX_SESSION_RESULTS);
  await t.quiet(() => chrome.windows.remove(win.id!));
});

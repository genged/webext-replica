import { defineCase } from '../../harness/case.js';

/**
 * chrome.sessions.getDevices: the filter and its maxResults, in range and out of it. The call
 * fires no onChanged; closing a window with a web page in it does (once, before
 * windows.onRemoved), and closing one with only the New Tab page doesn't.
 */
export default defineCase('sessions/get-devices', async (chrome, t) => {
  t.listen(chrome.sessions.onChanged);
  await chrome.sessions.getDevices({});
  await chrome.sessions.getDevices({ maxResults: 0 });
  await chrome.sessions.getDevices({ maxResults: 1 });
  await chrome.sessions.getDevices({ maxResults: 25 });
  await t.attempt(() => chrome.sessions.getDevices({ maxResults: 26 }));
  await t.attempt(() => chrome.sessions.getDevices({ maxResults: -1 }));
  await t.attempt(() => chrome.sessions.getDevices({ maxResults: 1.5 }));
  await t.attempt(() => chrome.sessions.getDevices({ maxResults: '1' } as never));
  await t.attempt(() => chrome.sessions.getDevices({ nope: 1 } as never));
  await t.wait(300);

  t.listen(chrome.windows.onRemoved);
  const web = await t.createWindow({ host: 'keep.test' });
  await t.createTabs(web.id!, 1, { hosts: ['other.test'] });
  await chrome.windows.remove(web.id!);
  await t.wait(300);
  const blank = await t.quiet(() => chrome.windows.create({}));
  await t.wait(300);
  await chrome.windows.remove(blank!.id!);
  await t.wait(300);
});

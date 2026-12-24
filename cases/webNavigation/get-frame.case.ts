import { defineCase } from '../../harness/case.js';

/** webNavigation.getFrame: finding a frame by document ID, alone and with a tab, frame or process ID. */
export default defineCase('webNavigation/get-frame', async (chrome, t) => {
  const c = chrome as any;
  const win = await t.createWindow({ host: 'frame.test' });
  const tabId = win.tabs![0].id!;
  const [other] = await t.createTabs(win.id!, 1, { hosts: ['other.test'] });
  const frame = () => t.quiet(async () => (await chrome.webNavigation.getAllFrames({ tabId }))![0]);
  const previous = (await frame()).documentId;
  await t.quiet(() => chrome.tabs.update(tabId, { url: t.url('frame-next.test') }));
  await t.waitForLoad(tabId);
  const { documentId, processId } = await frame();
  const get = (details: object) => t.attempt(() => c.webNavigation.getFrame(details));
  await get({ documentId });
  await get({ documentId, tabId, frameId: 0 });
  await get({ documentId, tabId });
  await get({ documentId, frameId: 0 });
  await get({ documentId, tabId: other.id });
  await get({ documentId, tabId: other.id, frameId: 0 });
  await get({ documentId, tabId, frameId: 876543210 });
  await get({ documentId, frameId: 876543210 });
  await get({ documentId, tabId: 987654321 });
  await get({ documentId: previous });
  await get({ documentId: previous, tabId, frameId: 0 });
  await get({ documentId: 'invalid' });
  await get({ documentId: 'invalid', tabId, frameId: 0 });
  await get({ documentId: 'abcdef0123456789abcdef0123456789' });
  await get({ documentId: '00000000000000000000000000000000' });
  await get({});
  await get({ tabId });
  await get({ frameId: 0 });
  await get({ tabId, frameId: 0, processId });
  await get({ tabId, frameId: 0, processId: 987654321 });
  await get({ documentId, processId: 987654321 });
});

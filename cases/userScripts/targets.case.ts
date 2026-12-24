import { defineCase } from '../../harness/case.js';

/** userScripts.execute: document and frame targets, a world ID and a file (the pages have one frame). */
export default defineCase('userScripts/targets', async (chrome, t) => {
  const us = (chrome as any).userScripts;
  const win = await t.createWindow({ host: 'us.test' });
  const tabId = win.tabs![0].id!;
  // Recorded: normalization names only the document IDs that Chrome has reported.
  const currentDocument = async () => (await chrome.webNavigation.getFrame({ tabId, frameId: 0 }))!.documentId;
  const previous = await currentDocument();
  await t.quiet(() => chrome.tabs.update(tabId, { url: t.url('us-next.test') }));
  await t.waitForLoad(tabId);
  const current = await currentDocument();
  // Frame 876543210 doesn't exist. Not a small number: Chrome can have given that to a real frame
  // (see content/send-message).
  const js = [{ code: '"ran"' }];
  const call = (target: object, rest: object = {}) => t.attempt(() => us.execute({ target: { tabId, ...target }, js, ...rest }));
  await call({ documentIds: [current] });
  await call({ documentIds: [previous] });
  await call({ documentIds: [current, previous] });
  await call({ documentIds: [] });
  await call({ documentIds: ['invalid'] });
  await call({ documentIds: ['abcdef0123456789abcdef0123456789'] });
  await call({ documentIds: ['00000000000000000000000000000000'] });
  await call({ documentIds: [current, current] });
  await call({ frameIds: [0] });
  await call({ frameIds: [876543210] });
  await call({ frameIds: [0, 876543210] });
  await call({ frameIds: [] });
  await call({ frameIds: [0, 0] });
  await call({ allFrames: true });
  await call({ allFrames: false, frameIds: [0] });
  await call({ allFrames: true, frameIds: [0] });
  await call({ allFrames: true, documentIds: [current] });
  await call({ documentIds: [current], frameIds: [0] });
  await call({}, { world: 'USER_SCRIPT' });
  await call({}, { worldId: 'other' });
  await call({}, { world: 'MAIN', worldId: 'other' });
  await call({}, { js: [{ file: 'content.js' }] });
  await call({}, { js: [{ file: 'missing.js' }] });
  // Which error wins: the target's or the file's?
  await call({ frameIds: [876543210] }, { js: [{ file: 'missing.js' }] });
  await call({ documentIds: ['invalid'] }, { js: [{ file: 'missing.js' }] });
  await call({ allFrames: true, frameIds: [0] }, { js: [{ file: 'missing.js' }] });
  await call({ tabId: 987654321, allFrames: true, frameIds: [0] });
  await call({ tabId: 987654321, documentIds: ['invalid'] });
  await call({ tabId: 987654321 }, { js: [{ file: 'missing.js' }] });
  await call({ allFrames: true, documentIds: [current], frameIds: [0] });
  await call({ frameIds: [876543210] }, { world: 'MAIN', worldId: 'other' });
  await call({ tabId: 987654321 }, { js: [] });
  await call({ frameIds: [876543210] }, { js: [] });
}, { userScripts: true });

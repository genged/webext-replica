import { defineCase } from '../../harness/case.js';

/**
 * scripting.insertCSS / removeCSS: document and frame targets, files and origin, and
 * executeScript's frame targets (the pages have one frame).
 */
export default defineCase('scripting/targets', async (chrome, t) => {
  const c = chrome as any;
  const win = await t.createWindow({ host: 'page.test' });
  const tabId = win.tabs![0].id!;
  // Recorded: normalization names only the document IDs that Chrome has reported.
  const currentDocument = async () => (await chrome.webNavigation.getFrame({ tabId, frameId: 0 }))!.documentId;
  const previous = await currentDocument();
  await t.quiet(() => chrome.tabs.update(tabId, { url: t.url('next.test') }));
  await t.waitForLoad(tabId);
  const current = await currentDocument();
  // Frame 876543210 doesn't exist. Not a small number: Chrome can have given that to a real frame
  // (see content/send-message).
  const css = 'body { color: red }';
  for (const method of ['insertCSS', 'removeCSS'] as const) {
    const call = (target: object, rest: object = { css }) => t.attempt(() => c.scripting[method]({ target: { tabId, ...target }, ...rest }));
    await call({ documentIds: [current] });
    await call({ documentIds: [previous] });
    await call({ documentIds: [current, previous] });
    await call({ documentIds: [] });
    await call({ documentIds: ['invalid'] });
    await call({ documentIds: ['abcdef0123456789abcdef0123456789'] });
    await call({ documentIds: [current, current] });
    await call({ frameIds: [0] });
    await call({ frameIds: [876543210] });
    await call({ frameIds: [0, 876543210] });
    await call({ frameIds: [] });
    await call({ allFrames: true });
    await call({ allFrames: false, frameIds: [0] });
    await call({ allFrames: true, frameIds: [0] });
    await call({ allFrames: true, documentIds: [current] });
    await call({ documentIds: [current], frameIds: [0] });
    await call({}, { files: ['style.css'] });
    await call({}, { files: ['/style.css'] });
    await call({}, { files: ['content.js'] });
    await call({}, { files: ['missing.css'] });
    await call({}, { files: [] });
    // Which error wins: the target's or the file's?
    await call({ frameIds: [876543210] }, { files: ['missing.css'] });
    await call({ frameIds: [876543210] }, { files: ['content.js'] });
    await call({ documentIds: ['invalid'] }, { files: ['missing.css'] });
    await call({ allFrames: true, frameIds: [0] }, { files: ['missing.css'] });
    await call({ allFrames: true, frameIds: [0] }, { files: [] });
    await call({ tabId: 987654321, allFrames: true, frameIds: [0] });
    await call({ tabId: 987654321, documentIds: ['invalid'] });
    await call({ tabId: 987654321 }, { files: ['missing.css'] });
    await call({ allFrames: true, documentIds: [current], frameIds: [0] });
    await call({}, { css, origin: 'USER' });
    await call({}, { css, origin: 'AUTHOR' });
  }
  const run = (target: object) => t.attempt(() => c.scripting.executeScript({ target: { tabId, ...target }, func: () => 'ran' }));
  await run({ frameIds: [0] });
  await run({ frameIds: [] });
  await run({ frameIds: [0, 876543210] });
  await run({ frameIds: [0, 0] });
  await run({ allFrames: false, frameIds: [0] });
  await run({ allFrames: true, frameIds: [0] });
  await run({ tabId: 987654321, allFrames: true, frameIds: [0] });
  await run({ tabId: 987654321, documentIds: ['invalid'] });
  await t.attempt(() => c.scripting.executeScript({ target: { tabId: 987654321 }, files: ['missing.js'] }));
  await t.attempt(() => c.scripting.executeScript({ target: { tabId, frameIds: [876543210] }, files: ['missing.js'] }));
  await t.attempt(() => c.scripting.executeScript({ target: { tabId, allFrames: true, frameIds: [0] }, files: ['missing.js'] }));
  // Removing CSS that was never inserted.
  await chrome.scripting.removeCSS({ target: { tabId }, css: 'p { color: blue }' });
});

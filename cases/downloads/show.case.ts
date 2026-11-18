import { defineCase } from '../../harness/case.js';

/** downloads.show and showDefaultFolder (they open the OS file manager). */
export default defineCase('downloads/show', async (chrome, t) => {
  await t.quiet(() => chrome.downloads.erase({}));
  const id = await t.quiet(() => chrome.downloads.download({ url: t.url('dl.test', '/show.html') }));
  await t.wait(1500);
  await t.attempt(() => chrome.downloads.show(id));
  await t.attempt(() => chrome.downloads.show(987654));
  await t.attempt(() => chrome.downloads.showDefaultFolder());
  await t.quiet(async () => {
    await chrome.downloads.removeFile(id).catch(() => {});
    await chrome.downloads.erase({});
  });
});

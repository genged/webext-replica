import { defineCase } from '../../harness/case.js';

/** downloads: download a page, search, erase, and errors. */
export default defineCase('downloads/basics', async (chrome, t) => {
  await t.quiet(() => chrome.downloads.erase({}));
  for (const ev of [chrome.downloads.onCreated, chrome.downloads.onErased]) t.listen(ev);
  // Chrome coalesces onChanged deltas differently from run to run: record them merged.
  const changes: Record<string, unknown> = {};
  chrome.downloads.onChanged.addListener((d) => Object.assign(changes, d));
  const id = await chrome.downloads.download({ url: t.url('dl.test', '/file.txt'), filename: 'replica-test.txt', conflictAction: 'overwrite' as any });
  await t.wait(1500);
  const merged: any = { ...changes, id: changes.id === id ? 'the download' : changes.id };
  if (merged.endTime) merged.endTime = { current: typeof merged.endTime.current };
  if (merged.filename) merged.filename = { current: String(merged.filename.current).split('/').pop(), previous: merged.filename.previous };
  t.record('onChanged, merged', merged);
  await chrome.downloads.search({ id });
  await chrome.downloads.search({ query: ['replica-test'] });
  await t.attempt(() => chrome.downloads.download({ url: 'not a url' }));
  await t.attempt(() => chrome.downloads.download({ url: t.url('dl.test'), filename: '../escape.txt' }));
  await t.attempt(() => chrome.downloads.pause(id));
  await t.attempt(() => chrome.downloads.cancel(987654));
  await t.attempt(() => chrome.downloads.resume(id));
  await chrome.downloads.removeFile(id);
  await chrome.downloads.search({ id });
  await chrome.downloads.erase({ id });
  await chrome.downloads.search({ id });
}, { covers: ['downloads.onChanged'] });

import { defineCase } from '../../harness/case.js';

/** onDeterminingFilename, the download UI and shelf switches, and calls that need a user or a danger. */
export default defineCase('downloads/extras', async (chrome, t) => {
  await t.quiet(() => chrome.downloads.erase({}));
  const rename = (item: chrome.downloads.DownloadItem, suggest: (s?: chrome.downloads.FilenameSuggestion) => void) => {
    t.record('determining', { filename: item.filename, mime: item.mime, url: item.url });
    suggest({ filename: 'renamed.html', conflictAction: 'overwrite' as any });
  };
  chrome.downloads.onDeterminingFilename.addListener(rename);
  const id = await chrome.downloads.download({ url: t.url('dl.test', '/doc.html') });
  await t.wait(1500);
  chrome.downloads.onDeterminingFilename.removeListener(rename);
  const [item] = await t.quiet(() => chrome.downloads.search({ id }));
  t.record('saved as', { name: item.filename.split('/').pop(), state: item.state });
  const exists = async (label: string) => t.record(label, (await t.quiet(() => chrome.downloads.search({ id }))).length);
  await chrome.downloads.setUiOptions({ enabled: false });
  await chrome.downloads.setUiOptions({ enabled: true });
  await exists('after setUiOptions');
  await t.attempt(() => (chrome.downloads as any).setShelfEnabled(false));
  await exists('after setShelfEnabled');
  await t.attempt(() => chrome.downloads.open(id));
  t.listen(chrome.downloads.onErased);
  await t.attempt(() => chrome.downloads.acceptDanger(id));
  await t.wait(300);
  await exists('after acceptDanger');
  // acceptDanger erased that one: download again for the icon.
  const id2 = await t.quiet(() => chrome.downloads.download({ url: t.url('dl.test', '/icon.html') }));
  await t.wait(1500);
  const icon = await t.quiet(() => chrome.downloads.getFileIcon(id2, { size: 16 }).catch((e: Error) => `error: ${e.message}`));
  t.record('icon', typeof icon === 'string' ? icon.slice(0, 22) : icon);
  await t.attempt(() => chrome.downloads.getFileIcon(987654, { size: 16 }));
  await t.attempt(() => chrome.downloads.getFileIcon(id2, { size: 20 as any }));
  await chrome.downloads.removeFile(id2);
  await t.attempt(() => chrome.downloads.removeFile(id2));
  await t.quiet(() => chrome.downloads.erase({}));
}, { covers: ['downloads.onDeterminingFilename'] });

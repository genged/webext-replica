import { defineCase } from '../../harness/case.js';

/**
 * history.search right after the visits, with no wait between them: the order of pages visited
 * back to back, and endTime one millisecond after now, which takes in a visit made just before.
 * (endTime = now isn't here: Chrome finds that visit in some runs only. See SPEC.md, "Known limits".)
 */
export default defineCase('history/search-no-wait', async (chrome, t) => {
  const hosts = (items: chrome.history.HistoryItem[]) => items.map((i) => ({ url: i.url, visitCount: i.visitCount }));

  t.record('A, B, A back to back', hosts(await t.quiet(async () => {
    await chrome.history.deleteAll();
    for (const host of ['a.test', 'b.test', 'a.test']) await chrome.history.addUrl({ url: t.url(host) });
    return chrome.history.search({ text: '', startTime: 0 });
  })));

  t.record('A, then at once endTime: now + 1 ms', hosts(await t.quiet(async () => {
    await chrome.history.deleteAll();
    await chrome.history.addUrl({ url: t.url('a.test') });
    return chrome.history.search({ text: '', startTime: 0, endTime: t.now() + 1 });
  })));

  await t.quiet(() => chrome.history.deleteAll());
});

import { defineCase } from '../../harness/case.js';

/** chrome.history: visits from page loads and addUrl, search, getVisits, deletes, events. */
export default defineCase('history/basics', async (chrome, t) => {
  await t.quiet(() => chrome.history.deleteAll());
  for (const ev of [chrome.history.onVisited, chrome.history.onVisitRemoved]) t.listen(ev);
  const win = await t.createWindow({ host: 'hist.test' });
  await t.wait(500);
  await chrome.history.addUrl({ url: t.url('added.test') });
  await chrome.history.addUrl({ url: t.url('added.test') });
  await chrome.history.search({ text: '', startTime: 0 });
  await chrome.history.search({ text: 'added', startTime: 0, maxResults: 1 });
  await chrome.history.getVisits({ url: t.url('added.test') });
  await chrome.history.getVisits({ url: t.url('never.test') });
  await chrome.history.deleteUrl({ url: t.url('added.test') });
  await chrome.history.search({ text: '', startTime: 0 });
  await t.attempt(() => chrome.history.addUrl({ url: 'not a url' }));
  await chrome.history.addUrl({ url: t.url('range.test') });
  await chrome.history.deleteRange({ startTime: 0, endTime: 4102444800000 });
  await chrome.history.search({ text: '', startTime: 0 });
  await chrome.history.deleteAll();
  await chrome.history.search({ text: '', startTime: 0 });
  await t.quiet(() => chrome.windows.remove(win.id!));
});

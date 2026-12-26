import { defineCase } from '../../harness/case.js';

/**
 * history.search with endTime: which visits it takes in, alone and with startTime, text and
 * maxResults, for a page visited again after it. (Times aren't in the recording: each search
 * says which pages it found, in order, and which visit each one's lastVisitTime is.)
 */
export default defineCase('history/search-end-time', async (chrome, t) => {
  await t.quiet(() => chrome.history.deleteAll());
  /** When each visit was: twice.test, once.test, twice.test again, last.test. */
  const at: Record<string, number> = {};
  for (const [label, host] of [['twice 1', 'twice.test'], ['once', 'once.test'], ['twice 2', 'twice.test'], ['last', 'last.test']] as const) {
    await t.quiet(async () => {
      await chrome.history.addUrl({ url: t.url(host) });
      const visits = await chrome.history.getVisits({ url: t.url(host) });
      at[label] = Math.max(...visits.map((v) => v.visitTime!));
    });
    await t.wait(100);
  }
  const search = async (label: string, query: Partial<chrome.history.HistoryQuery>) => {
    const items = await t.quiet(() => chrome.history.search({ text: '', ...query }));
    t.record(label, items.map((i) => ({
      url: i.url,
      visitCount: i.visitCount,
      lastVisit: Object.keys(at).find((k) => at[k] === i.lastVisitTime) ?? 'another time',
    })));
  };

  for (const [label, time] of Object.entries(at)) {
    await search(`endTime: 1 ms before "${label}"`, { startTime: 0, endTime: time - 1 });
    await search(`endTime: exactly "${label}"`, { startTime: 0, endTime: time });
    await search(`endTime: 1 ms after "${label}"`, { startTime: 0, endTime: time + 1 });
  }
  // Without startTime, it is 24 hours ago, whatever endTime is.
  await search('no startTime, endTime after "once"', { endTime: at.once + 1 });
  await search('no startTime, endTime two days ago', { endTime: at.once - 2 * 86400_000 });
  // Both ends.
  await search('only "once" in range', { startTime: at.once - 1, endTime: at.once + 1 });
  await search('only "twice 1" in range', { startTime: at['twice 1'] - 1, endTime: at['twice 1'] + 1 });
  await search('only "twice 2" in range', { startTime: at['twice 2'] - 1, endTime: at['twice 2'] + 1 });
  await search('between two visits', { startTime: at.once + 1, endTime: at['twice 2'] - 1 });
  await search('startTime exactly "once", endTime exactly "twice 2"', { startTime: at.once, endTime: at['twice 2'] });
  await search('startTime and endTime exactly "once"', { startTime: at.once, endTime: at.once });
  await search('startTime after endTime', { startTime: at.last + 1, endTime: at.once });
  // With text and maxResults.
  await search('text "twice", endTime after "twice 1"', { text: 'twice', startTime: 0, endTime: at['twice 1'] + 1 });
  await search('text "twice", endTime before "twice 1"', { text: 'twice', startTime: 0, endTime: at['twice 1'] - 1 });
  await search('text "twice", only "once" in range', { text: 'twice', startTime: at.once - 1, endTime: at.once + 1 });
  await search('text "last", endTime after "once"', { text: 'last', startTime: 0, endTime: at.once + 1 });
  await search('text "test", endTime after "once"', { text: 'test', startTime: 0, endTime: at.once + 1 });
  await search('maxResults 1, endTime after "once"', { startTime: 0, endTime: at.once + 1, maxResults: 1 });
  await search('maxResults 1, endTime after "twice 2"', { startTime: 0, endTime: at['twice 2'] + 1, maxResults: 1 });

  // Values that aren't a visit's time, and refused ones.
  for (const endTime of [4102444800000, 0, -1, 1.5]) await t.attempt(() => chrome.history.search({ text: '', startTime: 0, endTime }));
  for (const endTime of ['0', true, {}, null, NaN, Infinity]) await t.attempt(() => chrome.history.search({ text: '', startTime: 0, endTime: endTime as number }));
  await t.quiet(() => chrome.history.deleteAll());
}, { coversOptions: { 'history.search': ['query.endTime'] } });

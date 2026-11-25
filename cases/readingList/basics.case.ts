import { defineCase } from '../../harness/case.js';

/** chrome.readingList: add, query, update, remove, their events, and errors. */
export default defineCase('readingList/basics', async (chrome, t) => {
  const rl = chrome.readingList;
  // Start from an empty list (earlier runs may leave entries).
  await t.quiet(async () => {
    for (const e of await rl.query({})) await rl.removeEntry({ url: e.url });
  });
  for (const ev of [rl.onEntryAdded, rl.onEntryRemoved, rl.onEntryUpdated]) t.listen(ev);
  await rl.query({});
  await rl.addEntry({ url: 'https://a.test/', title: 'A', hasBeenRead: false });
  await rl.addEntry({ url: 'https://b.test/page?q=1#frag', title: 'B', hasBeenRead: true });
  await rl.addEntry({ url: 'http://c.test', title: 'C page', hasBeenRead: false });
  await rl.query({});
  await rl.query({ hasBeenRead: false });
  await rl.query({ url: 'https://a.test/' });
  await rl.query({ url: 'https://a.test' });
  await rl.query({ title: 'B' });
  await rl.query({ title: 'b' });
  await rl.query({ url: 'https://*.test/*' } as any);
  await t.attempt(() => rl.addEntry({ url: 'https://a.test/', title: 'again', hasBeenRead: false }));
  await t.attempt(() => rl.addEntry({ url: 'not a url', title: 'x', hasBeenRead: false }));
  await t.attempt(() => rl.addEntry({ url: 'chrome://settings', title: 'x', hasBeenRead: false }));
  await t.attempt(() => rl.addEntry({ url: 'file:///tmp/x', title: 'x', hasBeenRead: false }));
  await t.attempt(() => rl.addEntry({ url: 'https://d.test/', title: '', hasBeenRead: false }));
  const times = async (label: string) => {
    const [e] = await t.quiet(() => rl.query({ url: 'https://a.test/' }));
    t.record(label, { updatedAfterCreation: e.lastUpdateTime > e.creationTime, lastUpdateTime: e.lastUpdateTime === last ? 'unchanged' : 'changed' });
    last = e.lastUpdateTime;
  };
  let last = (await t.quiet(() => rl.query({ url: 'https://a.test/' })))[0].lastUpdateTime;
  await t.wait(50);
  await rl.updateEntry({ url: 'https://a.test/', hasBeenRead: true });
  await times('after marking read');
  await t.wait(50);
  await rl.updateEntry({ url: 'https://a.test/', title: 'A2' });
  await times('after a new title');
  await t.wait(50);
  await rl.updateEntry({ url: 'https://a.test/', hasBeenRead: false });
  await times('after marking unread');
  await t.wait(50);
  await rl.updateEntry({ url: 'https://a.test/', hasBeenRead: true });
  await rl.updateEntry({ url: 'https://a.test/', title: 'A2', hasBeenRead: true });
  await t.attempt(() => rl.updateEntry({ url: 'https://a.test/' }));
  await t.attempt(() => rl.updateEntry({ url: 'https://missing.test/', title: 'x' }));
  await t.attempt(() => rl.updateEntry({ url: 'https://a.test/', title: '' }));
  await rl.query({ url: 'https://a.test/' });
  await rl.removeEntry({ url: 'https://a.test/' });
  await t.attempt(() => rl.removeEntry({ url: 'https://a.test/' }));
  await t.attempt(() => rl.removeEntry({ url: 'not a url' }));
  await t.attempt(() => rl.updateEntry({ url: 'https://missing.test/' }));
  await t.attempt(() => rl.updateEntry({ url: 'not a url' }));
  await t.attempt(() => rl.updateEntry({ url: 'chrome://settings', title: 'x' }));
  await t.attempt(() => rl.query({ url: 'not a url' }));
  await t.attempt(() => rl.query({ url: 'chrome://settings' }));
  await rl.query({});
  const [entry] = await t.quiet(() => rl.query({ url: 'https://b.test/page?q=1#frag' }));
  // B is added read: Chrome stores it unread, then marks it read, so lastUpdateTime equals
  // creationTime or lands a millisecond after it (both seen on Chrome 158).
  const sinceCreation = entry ? entry.lastUpdateTime - entry.creationTime : NaN;
  t.record('times', entry ? { updatedAtCreation: sinceCreation >= 0 && sinceCreation < 1000, recent: Math.abs(t.now() - entry.creationTime) < 60_000 } : null);
  await t.quiet(async () => {
    for (const e of await rl.query({})) await rl.removeEntry({ url: e.url });
  });
});

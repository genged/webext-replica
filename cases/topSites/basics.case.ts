import { defineCase } from '../../harness/case.js';

/**
 * chrome.topSites.get: a profile without history has Chrome's prepopulated list. Visits
 * don't show up at once: Chrome recomputes top sites on its own schedule (in a probe, not
 * within two minutes of several page loads), so the replica takes them from
 * replica.seed.topSites instead of deriving them from history.
 */
export default defineCase('topSites/basics', async (chrome, t) => {
  await t.quiet(() => chrome.history.deleteAll());
  await t.wait(1000);
  await chrome.topSites.get();
  const win = await t.createWindow({ host: 'top1.test' });
  await t.createTabs(win.id!, 2, { hosts: ['top2.test', 'top2.test'] });
  await chrome.topSites.get();
  await t.attempt(() => (chrome.topSites.get as any)(1));
  await t.quiet(() => chrome.windows.remove(win.id!));
  await t.quiet(() => chrome.history.deleteAll());
});

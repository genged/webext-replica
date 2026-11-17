import { defineCase } from '../../harness/case.js';

export default defineCase('storage/quota', async (chrome, t) => {
  t.record('sync constants', {
    QUOTA_BYTES: chrome.storage.sync.QUOTA_BYTES,
    QUOTA_BYTES_PER_ITEM: chrome.storage.sync.QUOTA_BYTES_PER_ITEM,
    MAX_ITEMS: chrome.storage.sync.MAX_ITEMS,
    local: chrome.storage.local.QUOTA_BYTES,
    session: chrome.storage.session.QUOTA_BYTES,
  });
  await t.attempt(() => chrome.storage.sync.set({ big: 'x'.repeat(8192) }));
  await chrome.storage.sync.set({ ok: 'x'.repeat(8000) });
  await chrome.storage.sync.getBytesInUse(null);
  await chrome.storage.sync.getBytesInUse('ok');
  t.record('sync keys', Object.keys(await t.quiet(() => chrome.storage.sync.get(null))));
  await t.attempt(() => chrome.storage.session.set({ huge: 'x'.repeat(10 * 1024 * 1024) }));
  t.record('session keys', Object.keys(await t.quiet(() => chrome.storage.session.get(null))));
});

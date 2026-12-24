import { defineCase } from '../../harness/case.js';

/** cookies.getPartitionKey for a tab's top frame, and errors. */
export default defineCase('cookies/partition-key', async (chrome, t) => {
  const c = chrome as any;
  const win = await t.createWindow({ host: 'pk.test' });
  const tabId = win.tabs![0].id!;
  await t.attempt(() => c.cookies.getPartitionKey({ tabId, frameId: 0 }));
  await t.attempt(() => c.cookies.getPartitionKey({ tabId, frameId: 876543210 }));
  await t.attempt(() => c.cookies.getPartitionKey({ tabId: 987654321, frameId: 0 }));
  await t.attempt(() => c.cookies.getPartitionKey({}));
});

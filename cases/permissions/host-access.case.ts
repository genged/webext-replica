import { defineCase } from '../../harness/case.js';

/** permissions.addHostAccessRequest / removeHostAccessRequest. */
export default defineCase('permissions/host-access', async (chrome, t) => {
  const c = chrome as any;
  const win = await t.createWindow();
  const tabId = win.tabs![0].id!;
  await t.attempt(() => c.permissions.addHostAccessRequest({ tabId }));
  await t.attempt(() => c.permissions.removeHostAccessRequest({ tabId }));
  await t.attempt(() => c.permissions.addHostAccessRequest({ pattern: 'http://w.test/*' }));
  await t.attempt(() => c.permissions.addHostAccessRequest({}));
  await t.attempt(() => c.permissions.removeHostAccessRequest({ tabId: 987654321 }));
});

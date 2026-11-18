import { defineCase } from '../../harness/case.js';

/** identity.getAccounts without signed-in accounts. */
export default defineCase('identity/accounts', async (chrome, t) => {
  await t.attempt(() => (chrome.identity as any).getAccounts());
});

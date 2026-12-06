import { defineCase } from '../../harness/case.js';

/** identity.getProfileUserInfo's accountStatus, without a signed-in profile. */
export default defineCase('identity/profile-status', async (chrome, t) => {
  const c = chrome as any;
  await chrome.identity.getProfileUserInfo({ accountStatus: 'SYNC' as any });
  await chrome.identity.getProfileUserInfo({ accountStatus: 'ANY' as any });
  await chrome.identity.getProfileUserInfo();
  await t.attempt(() => c.identity.getProfileUserInfo({ accountStatus: 'NOPE' }));
});

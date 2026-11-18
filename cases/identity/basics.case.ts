import { defineCase } from '../../harness/case.js';

/** chrome.identity without a signed-in profile or oauth2 manifest key. */
export default defineCase('identity/basics', async (chrome, t) => {
  t.record('redirect', chrome.identity.getRedirectURL());
  t.record('redirect path', chrome.identity.getRedirectURL('cb'));
  await chrome.identity.getProfileUserInfo({});
  await t.attempt(() => chrome.identity.getAuthToken({ interactive: false }));
  await t.attempt(() => chrome.identity.launchWebAuthFlow({ url: t.url('webauth.test'), interactive: false }));
  await t.attempt(() => chrome.identity.clearAllCachedAuthTokens());
  await t.attempt(() => chrome.identity.removeCachedAuthToken({ token: 'not-a-token' }));
});

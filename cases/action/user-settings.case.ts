import { defineCase } from '../../harness/case.js';

/** action.onUserSettingsChanged when the user pins and unpins the toolbar button. */
export default defineCase('action/user-settings', async (chrome, t) => {
  t.listen(chrome.action.onUserSettingsChanged);
  await chrome.action.getUserSettings();
  await t.host({ op: 'pinAction', pinned: true });
  await chrome.action.getUserSettings();
  await t.host({ op: 'pinAction', pinned: true });
  await t.host({ op: 'pinAction', pinned: false });
  await chrome.action.getUserSettings();
});

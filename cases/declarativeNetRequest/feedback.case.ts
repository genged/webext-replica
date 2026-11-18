import { defineCase } from '../../harness/case.js';

/** getMatchedRules, onRuleMatchedDebug (unpacked extensions) and the action-count badge. */
export default defineCase('declarativeNetRequest/feedback', async (chrome, t) => {
  const dnr = chrome.declarativeNetRequest;
  await t.quiet(async () => dnr.updateSessionRules({ removeRuleIds: (await dnr.getSessionRules()).map((r) => r.id) }));
  const win = await t.createWindow();
  await dnr.setExtensionActionOptions({ displayActionCountAsBadgeText: true });
  t.listen(dnr.onRuleMatchedDebug);
  await dnr.updateSessionRules({ addRules: [{ id: 10, priority: 1, action: { type: 'block' }, condition: { urlFilter: '||feedback.test', resourceTypes: ['main_frame'] } } as any] });
  const tab = await chrome.tabs.create({ windowId: win.id, url: t.url('feedback.test'), active: false });
  await t.wait(1000);
  await dnr.getMatchedRules({ tabId: tab.id! });
  // (getMatchedRules({}) would also list matches from earlier runs in the same browser.)
  await chrome.action.getBadgeText({ tabId: tab.id! });
  await dnr.setExtensionActionOptions({ tabUpdate: { tabId: tab.id!, increment: 2 } });
  await chrome.action.getBadgeText({ tabId: tab.id! });
  await t.attempt(() => dnr.setExtensionActionOptions({ tabUpdate: { tabId: 987654321, increment: 1 } }));
  await dnr.setExtensionActionOptions({ displayActionCountAsBadgeText: false });
  await chrome.action.getBadgeText({ tabId: tab.id! });
  await t.quiet(() => dnr.updateSessionRules({ removeRuleIds: [10] }));
});

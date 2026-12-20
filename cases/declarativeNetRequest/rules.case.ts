import { defineCase } from '../../harness/case.js';

/** declarativeNetRequest: dynamic and session rules, validation errors, testMatchOutcome, and blocking a page load. */
export default defineCase('declarativeNetRequest/rules', async (chrome, t) => {
  const c = chrome as any;
  const dnr = chrome.declarativeNetRequest;
  await t.quiet(async () => {
    await dnr.updateDynamicRules({ removeRuleIds: (await dnr.getDynamicRules()).map((r) => r.id) });
    await dnr.updateSessionRules({ removeRuleIds: (await dnr.getSessionRules()).map((r) => r.id) });
  });
  const block = { id: 1, priority: 1, action: { type: 'block' }, condition: { urlFilter: '||blocked.test', resourceTypes: ['main_frame'] } } as any;
  await dnr.updateDynamicRules({ addRules: [block] });
  await dnr.getDynamicRules();
  await dnr.getDynamicRules({ ruleIds: [2] });
  await t.attempt(() => dnr.updateDynamicRules({ addRules: [block] }));
  await t.attempt(() => dnr.updateDynamicRules({ addRules: [{ id: 0, action: { type: 'block' }, condition: {} } as any] }));
  await t.attempt(() => dnr.updateDynamicRules({ addRules: [{ id: 5, action: { type: 'redirect' }, condition: { urlFilter: 'x' } } as any] }));
  await t.attempt(() => dnr.updateDynamicRules({ addRules: [{ id: 6, action: { type: 'block' }, condition: { urlFilter: 'x', regexFilter: 'y' } } as any] }));
  await t.attempt(() => c.declarativeNetRequest.updateDynamicRules({ addRules: [{ id: 7, action: { type: 'nope' }, condition: {} }] }));
  await dnr.updateSessionRules({ addRules: [{ id: 2, priority: 2, action: { type: 'allow' }, condition: { urlFilter: '||allowed.blocked.test' } } as any] });
  await dnr.getSessionRules();
  await dnr.testMatchOutcome({ url: 'http://blocked.test/', type: 'main_frame' as any });
  await dnr.testMatchOutcome({ url: 'http://allowed.blocked.test/', type: 'main_frame' as any });
  await dnr.testMatchOutcome({ url: 'http://other.test/', type: 'main_frame' as any });
  const methodRequest = { url: 'http://method.test/', type: 'main_frame' } as const;
  const methodConditions: chrome.declarativeNetRequest.RuleCondition[] = [
    { requestMethods: ['post'] }, { excludedRequestMethods: ['post'] }, { requestMethods: ['get'] },
  ];
  for (const condition of methodConditions) {
    await dnr.updateSessionRules({ addRules: [{
      id: 10, action: { type: 'block' },
      condition: { requestDomains: ['method.test'], resourceTypes: [methodRequest.type], ...condition },
    }] });
    await dnr.testMatchOutcome(methodRequest);
    await dnr.testMatchOutcome({ ...methodRequest, method: 'get' });
    await dnr.testMatchOutcome({ ...methodRequest, method: 'post' });
    await dnr.updateSessionRules({ removeRuleIds: [10] });
  }
  await dnr.isRegexSupported({ regex: '^https?://a\\.test/(.*)$' });
  await dnr.isRegexSupported({ regex: '(' });
  await dnr.getAvailableStaticRuleCount();
  await dnr.getEnabledRulesets();
  t.record('constants', { dynamic: dnr.MAX_NUMBER_OF_DYNAMIC_RULES, session: dnr.MAX_NUMBER_OF_SESSION_RULES, regex: dnr.MAX_NUMBER_OF_REGEX_RULES, GUARANTEED_MINIMUM_STATIC_RULES: dnr.GUARANTEED_MINIMUM_STATIC_RULES });
  const win = await t.createWindow();
  t.listen(chrome.tabs.onUpdated);
  const tab = await chrome.tabs.create({ windowId: win.id, url: t.url('blocked.test'), active: false });
  // Wait for the load, not a fixed time: a slow runner can take longer than a second, and the
  // load events would then land on the tabs.get below.
  await t.waitForLoad(tab.id!);
  await chrome.tabs.get(tab.id!);
  await dnr.updateDynamicRules({ addRules: [{ id: 3, priority: 1, action: { type: 'redirect', redirect: { url: 'http://target.test/landing' } }, condition: { urlFilter: '||redirect.test', resourceTypes: ['main_frame'] } } as any] });
  for (const ev of [chrome.webRequest.onBeforeRequest, chrome.webRequest.onBeforeRedirect]) t.listen(ev as any, { urls: ['http://redirect.test/*', 'http://target.test/*'] });
  const moved = await chrome.tabs.create({ windowId: win.id, url: t.url('redirect.test', '/from'), active: false });
  await t.waitForLoad(moved.id!);
  await chrome.tabs.get(moved.id!);
  await dnr.updateDynamicRules({ removeRuleIds: [3] });
  await dnr.updateDynamicRules({ removeRuleIds: [1, 99] });
  await dnr.updateSessionRules({ removeRuleIds: [2] });
  await dnr.getDynamicRules();
}, { ordering: { perTab: ['tabs.onUpdated'] } });

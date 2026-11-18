import { defineCase } from '../../harness/case.js';

/** Static rulesets from the manifest (ruleset_1 on, ruleset_2 off): enabling, disabling rules. */
export default defineCase('declarativeNetRequest/static', async (chrome, t) => {
  const dnr = chrome.declarativeNetRequest;
  const c = chrome as any;
  await dnr.getEnabledRulesets();
  await dnr.getAvailableStaticRuleCount();
  await dnr.testMatchOutcome({ url: 'http://static-block.test/', type: 'main_frame' as any });
  await dnr.testMatchOutcome({ url: 'http://static-off.test/', type: 'main_frame' as any });
  await dnr.updateEnabledRulesets({ disableRulesetIds: ['ruleset_1'], enableRulesetIds: ['ruleset_2'] });
  await dnr.getEnabledRulesets();
  await dnr.testMatchOutcome({ url: 'http://static-block.test/', type: 'main_frame' as any });
  await dnr.testMatchOutcome({ url: 'http://static-off.test/', type: 'main_frame' as any });
  await t.attempt(() => dnr.updateEnabledRulesets({ enableRulesetIds: ['nope'] }));
  await dnr.updateStaticRules({ rulesetId: 'ruleset_1', disableRuleIds: [2] });
  await dnr.getDisabledRuleIds({ rulesetId: 'ruleset_1' });
  await dnr.updateStaticRules({ rulesetId: 'ruleset_1', enableRuleIds: [2] });
  await dnr.getDisabledRuleIds({ rulesetId: 'ruleset_1' });
  await t.attempt(() => dnr.updateStaticRules({ rulesetId: 'nope', disableRuleIds: [1] }));
  await t.attempt(() => dnr.getDisabledRuleIds({ rulesetId: 'nope' }));
  await t.attempt(() => c.declarativeNetRequest.getDisabledRuleIds({}));
  await t.quiet(() => dnr.updateEnabledRulesets({ disableRulesetIds: ['ruleset_2'], enableRulesetIds: ['ruleset_1'] }));
});

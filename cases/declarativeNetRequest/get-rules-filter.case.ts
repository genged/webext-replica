import { defineCase } from '../../harness/case.js';

/**
 * getSessionRules and getDynamicRules with a filter: which rules ruleIds picks and in what order,
 * an empty list, IDs no rule has, repeated IDs, and the values the filter refuses.
 */
export default defineCase('declarativeNetRequest/get-rules-filter', async (chrome, t) => {
  const dnr = chrome.declarativeNetRequest;
  const clear = () =>
    t.quiet(async () => {
      await dnr.updateSessionRules({ removeRuleIds: (await dnr.getSessionRules()).map((r) => r.id) });
      await dnr.updateDynamicRules({ removeRuleIds: (await dnr.getDynamicRules()).map((r) => r.id) });
    });
  const rule = (id: number, urlFilter = `rule${id}`) => ({ id, action: { type: 'block' }, condition: { urlFilter } }) as chrome.declarativeNetRequest.Rule;
  await clear();
  await dnr.getSessionRules({ ruleIds: [1] });
  // A session and a dynamic rule can have the same ID: 5 is in both.
  await dnr.updateSessionRules({ addRules: [rule(5), rule(1), rule(3)] });
  await dnr.updateDynamicRules({ addRules: [rule(5, 'dynamic5'), rule(2, 'dynamic2')] });

  for (const get of [(f?: unknown) => dnr.getSessionRules(f as never), (f?: unknown) => dnr.getDynamicRules(f as never)]) {
    await get();
    await get({});
    await get({ ruleIds: [] });
    await get({ ruleIds: [5] });
    await get({ ruleIds: [3, 2, 1, 5] });
    await get({ ruleIds: [5, 5] });
    await get({ ruleIds: [99] });
    await get({ ruleIds: [99, 5] });
    await get({ ruleIds: [0, -1] });
    await t.attempt(() => get(undefined));
    await t.attempt(() => get(null));
    await t.attempt(() => get({ ruleIds: undefined }));
    await t.attempt(() => get({ ruleIds: null }));
    await t.attempt(() => get({ ruleIds: 5 }));
    await t.attempt(() => get({ ruleIds: ['5'] }));
    await t.attempt(() => get({ ruleIds: [1.5] }));
    await t.attempt(() => get({ ruleIds: [5, null] }));
    await t.attempt(() => get({ ruleIds: [2 ** 31] }));
    await t.attempt(() => get({ nope: 1 }));
    await t.attempt(() => get([5]));
  }

  // Where a replaced rule and a later one end up.
  await dnr.updateSessionRules({ removeRuleIds: [5], addRules: [rule(4), rule(5, 'replaced5')] });
  await dnr.getSessionRules();
  await dnr.getSessionRules({ ruleIds: [5, 4, 1] });
  await dnr.updateSessionRules({ removeRuleIds: [1] });
  await dnr.getSessionRules({ ruleIds: [1] });
  await clear();
});

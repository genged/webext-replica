import { defineCase } from '../../harness/case.js';

/** Which rules testMatchOutcome reports when several match: priority, action, ruleset and ID. */
export default defineCase('declarativeNetRequest/priority', async (chrome, t) => {
  const dnr = chrome.declarativeNetRequest;
  const clear = () =>
    t.quiet(async () => {
      await dnr.updateSessionRules({ removeRuleIds: (await dnr.getSessionRules()).map((r) => r.id) });
      await dnr.updateDynamicRules({ removeRuleIds: (await dnr.getDynamicRules()).map((r) => r.id) });
    });
  const actions: Record<string, unknown> = {
    block: { type: 'block' },
    allow: { type: 'allow' },
    upgradeScheme: { type: 'upgradeScheme' },
    redirect: { type: 'redirect', redirect: { url: 'https://target.test/' } },
    modifyHeaders: { type: 'modifyHeaders', requestHeaders: [{ header: 'x-a', operation: 'set', value: '1' }] },
    allowAllRequests: { type: 'allowAllRequests' },
  };
  const rule = (id: number, action: string, priority?: number): any => ({
    id,
    ...(priority ? { priority } : {}),
    action: actions[action],
    condition: { urlFilter: '||cdn.test', resourceTypes: ['sub_frame'] },
  });
  const outcome = (url = 'http://cdn.test/') => dnr.testMatchOutcome({ url, type: 'sub_frame' as any });

  // Each pair of actions at the same priority, in both ID orders.
  const names = Object.keys(actions);
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      for (const [a, b] of [[names[i], names[j]], [names[j], names[i]]]) {
        await clear();
        await dnr.updateSessionRules({ addRules: [rule(1, a), rule(2, b)] });
        await outcome();
      }
    }
  }
  // Same action, priority and condition: the order they were added, not the ID. (Larger sets and
  // different kinds of conditions follow Chromium's index: SPEC.md, "Known limits".)
  for (const order of [[1, 2], [2, 1], [1, 2, 3], [3, 1, 2], [2, 3, 1], [3, 2, 1]]) {
    await clear();
    await dnr.updateSessionRules({ addRules: order.map((id) => rule(id, 'block')) });
    await outcome();
  }
  // Added by separate calls, and replaced.
  await clear();
  for (const id of [2, 1, 3]) await dnr.updateSessionRules({ addRules: [rule(id, 'block')] });
  await outcome();
  await dnr.updateSessionRules({ removeRuleIds: [1], addRules: [rule(1, 'block')] });
  await dnr.getSessionRules();
  await outcome();
  // Header rules at the same priority.
  for (const order of [[1, 2, 3], [3, 1, 2]]) {
    await clear();
    await dnr.updateSessionRules({ addRules: order.map((id) => rule(id, 'modifyHeaders')) });
    await outcome();
  }
  await clear();
  await dnr.updateDynamicRules({ addRules: [rule(1, 'modifyHeaders')] });
  await dnr.updateSessionRules({ addRules: [rule(2, 'modifyHeaders')] });
  await outcome();
  for (const [s, d] of [[2, 1], [1, 2]]) {
    await clear();
    await dnr.updateSessionRules({ addRules: [rule(1, 'modifyHeaders', s)] });
    await dnr.updateDynamicRules({ addRules: [rule(2, 'modifyHeaders', d)] });
    await outcome();
  }
  // The action outranks the ruleset.
  await clear();
  await dnr.updateSessionRules({ addRules: [rule(1, 'allow')] });
  await dnr.updateDynamicRules({ addRules: [rule(2, 'block')] });
  await outcome();
  // A header rule above each other action.
  for (const a of ['block', 'redirect', 'upgradeScheme', 'allowAllRequests']) {
    await clear();
    await dnr.updateSessionRules({ addRules: [rule(1, 'modifyHeaders', 3), rule(2, a, 2), rule(3, 'modifyHeaders', 1)] });
    await outcome();
    await outcome('https://cdn.test/');
  }
  // Rules on response headers run in a later stage than the rest.
  const onHeaders = (id: number, action: string, priority: number) => ({ ...rule(id, action, priority), condition: { urlFilter: '||cdn.test', resourceTypes: ['sub_frame'], responseHeaders: [{ header: 'x-r' }] } });
  for (const [early, late] of [['block', 'allow'], ['allow', 'block'], ['redirect', 'block'], ['allowAllRequests', 'block'], ['modifyHeaders', 'block'], ['modifyHeaders', 'allow'], ['allow', 'redirect']]) {
    for (const [pe, pl] of [[1, 2], [2, 1], [1, 1]]) {
      await clear();
      await dnr.updateSessionRules({ addRules: [rule(1, early, pe), onHeaders(2, late, pl)] });
      await dnr.testMatchOutcome({ url: 'http://cdn.test/', type: 'sub_frame', responseHeaders: { 'x-r': ['1'] } } as any);
      await outcome();
    }
  }
  // Against an enabled static rule (priority 1, block).
  for (const p of [1, 2]) {
    await clear();
    await dnr.updateDynamicRules({ addRules: [{ ...rule(2, 'block', p), condition: { urlFilter: '||static-block.test', resourceTypes: ['main_frame'] } }] });
    await dnr.testMatchOutcome({ url: 'http://static-block.test/', type: 'main_frame' as any });
    await clear();
    await dnr.updateSessionRules({ addRules: [{ ...rule(2, 'block', p), condition: { urlFilter: '||static-block.test', resourceTypes: ['main_frame'] } }] });
    await dnr.testMatchOutcome({ url: 'http://static-block.test/', type: 'main_frame' as any });
  }
  // Across rulesets.
  for (const [s, d] of [[1, 1], [1, 2], [2, 1]]) {
    await clear();
    await dnr.updateSessionRules({ addRules: [rule(1, 'block', s)] });
    await dnr.updateDynamicRules({ addRules: [rule(2, 'block', d)] });
    await outcome();
  }
  // Several header rules, and an allow rule above, between and below them.
  for (const p of [0, 2, 4, 6]) {
    await clear();
    await dnr.updateSessionRules({ addRules: [rule(1, 'modifyHeaders', 3), rule(2, 'modifyHeaders', 5), rule(3, 'modifyHeaders', 1), ...(p ? [rule(4, 'allow', p)] : [])] });
    await outcome();
  }
  // upgradeScheme only applies to http.
  await clear();
  await dnr.updateSessionRules({ addRules: [rule(1, 'upgradeScheme', 2), rule(2, 'block', 1)] });
  await outcome();
  await outcome('https://cdn.test/');
  // A redirect to the request's own URL.
  await clear();
  await dnr.updateSessionRules({ addRules: [rule(1, 'redirect', 2), { ...rule(2, 'block', 1) }].map((r) => ({ ...r, condition: { urlFilter: '||target.test', resourceTypes: ['sub_frame'] } })) });
  await outcome('https://target.test/');
  await clear();
});

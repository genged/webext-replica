import { defineCase } from '../../harness/case.js';

/**
 * Rule count limits. Only outcomes are recorded (a call's arguments would put thousands of
 * rules in the trace). "Safe" rules are block, allow, allowAllRequests and upgradeScheme.
 */
export default defineCase('declarativeNetRequest/limits', async (chrome, t) => {
  const dnr = chrome.declarativeNetRequest;
  const clear = () =>
    t.quiet(async () => {
      await dnr.updateSessionRules({ removeRuleIds: (await dnr.getSessionRules()).map((r) => r.id) });
      await dnr.updateDynamicRules({ removeRuleIds: (await dnr.getDynamicRules()).map((r) => r.id) });
    });
  const rules = (n: number, over: Record<string, unknown> = {}, first = 1) =>
    Array.from({ length: n }, (_, i) => ({ id: first + i, action: { type: 'block' }, condition: { urlFilter: 'x' }, ...over })) as any[];
  const tryAdd = async (label: string, which: 'Session' | 'Dynamic', addRules: any[], removeRuleIds: number[] = []) => {
    const outcome = await t.quiet(async () => {
      try {
        await dnr[`update${which}Rules`]({ addRules, removeRuleIds });
        return 'ok';
      } catch (e) {
        return (e as Error).message;
      }
    });
    const count = await t.quiet(async () => (await dnr[`get${which}Rules`]()).length);
    t.record(label, { outcome, count });
  };
  const unsafe = { action: { type: 'redirect', redirect: { url: 'https://a.test/' } } };
  const regex = { condition: { regexFilter: 'x' } };

  for (const [which, max, maxUnsafe] of [['Session', 5000, 5000], ['Dynamic', 30000, 5000]] as const) {
    await clear();
    await tryAdd(`${which}: one over the limit`, which, rules(max + 1));
    await tryAdd(`${which}: at the limit`, which, rules(max));
    await tryAdd(`${which}: one more`, which, rules(1, {}, max + 1));
    await tryAdd(`${which}: one more, removing one`, which, rules(1, {}, max + 1), [1]);
    await clear();
    await tryAdd(`${which}: one unsafe rule over the unsafe limit`, which, rules(maxUnsafe + 1, unsafe));
    await tryAdd(`${which}: unsafe rules at the limit`, which, rules(maxUnsafe, unsafe));
    await tryAdd(`${which}: plus a safe rule`, which, rules(1, {}, maxUnsafe + 1));
    await clear();
    await tryAdd(`${which}: one regex rule over the regex limit`, which, rules(1001, regex));
    await tryAdd(`${which}: regex rules at the limit`, which, rules(1000, regex));
    await tryAdd(`${which}: one more regex rule`, which, rules(1, regex, 1001));
    await tryAdd(`${which}: plus a rule without a regex`, which, rules(1, {}, 1001));
  }
  // Are the limits shared between session and dynamic rules?
  await clear();
  await tryAdd('Shared regex: dynamic at the limit', 'Dynamic', rules(1000, regex));
  await tryAdd('Shared regex: then session', 'Session', rules(1000, regex));
  await clear();
  t.record('constants', Object.fromEntries(Object.entries(dnr).filter(([, v]) => typeof v !== 'function' && typeof v !== 'object').sort(([a], [b]) => a.localeCompare(b))));
});

import { defineCase } from '../../harness/case.js';

const TYPES = ['main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping', 'csp_report', 'media', 'websocket', 'webtransport', 'webbundle', 'other'];
const METHODS = ['connect', 'delete', 'get', 'head', 'options', 'patch', 'post', 'put', 'other'];

/**
 * Every resource type and request method, in session and dynamic rules: a rule per value,
 * then a request of each type or with each method (testMatchOutcome).
 */
export default defineCase('declarativeNetRequest/types-methods', async (chrome, t) => {
  const dnr = chrome.declarativeNetRequest as any;
  const request = (type: string, method?: string) => ({ url: type === 'websocket' ? 'wss://cdn.test/x' : 'https://cdn.test/x', type, ...(method ? { method } : {}) });
  for (const which of ['Session', 'Dynamic']) {
    const update = (o: unknown) => dnr[`update${which}Rules`](o);
    const clear = () => t.quiet(async () => update({ removeRuleIds: (await dnr[`get${which}Rules`]()).map((r: { id: number }) => r.id) }));
    const block = (id: number, condition: Record<string, unknown>) => ({ id, action: { type: 'block' }, condition: { urlFilter: '||cdn.test', ...condition } });
    // One rule per type: a request of each type matches at most one of them.
    await clear();
    await update({ addRules: TYPES.map((type, i) => block(i + 1, { resourceTypes: [type] })) });
    for (const type of TYPES) await t.attempt(() => dnr.testMatchOutcome(request(type)));
    // One rule per method.
    await clear();
    await update({ addRules: METHODS.map((method, i) => block(i + 1, { requestMethods: [method] })) });
    for (const method of METHODS) await t.attempt(() => dnr.testMatchOutcome(request('xmlhttprequest', method)));
    // An excluded type or method: a request of that one, and of another.
    for (const type of TYPES) {
      await clear();
      await update({ addRules: [block(1, { excludedResourceTypes: [type] })] });
      await t.attempt(() => dnr.testMatchOutcome(request(type)));
      await t.attempt(() => dnr.testMatchOutcome(request(type === 'image' ? 'script' : 'image')));
    }
    for (const method of METHODS) {
      await clear();
      await update({ addRules: [block(1, { excludedRequestMethods: [method] })] });
      await t.attempt(() => dnr.testMatchOutcome(request('xmlhttprequest', method)));
      await t.attempt(() => dnr.testMatchOutcome(request('xmlhttprequest', method === 'get' ? 'post' : 'get')));
    }
    await clear();
  }
});

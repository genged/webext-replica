import { defineCase } from '../../harness/case.js';

/**
 * Each action type and header operation, in session and dynamic rules: which rule a request
 * gets (testMatchOutcome) when several match, and which header changes are accepted.
 */
export default defineCase('declarativeNetRequest/actions', async (chrome, t) => {
  const dnr = chrome.declarativeNetRequest as any;
  for (const which of ['Session', 'Dynamic']) {
    const update = (o: unknown) => dnr[`update${which}Rules`](o);
    const clear = () => t.quiet(async () => update({ removeRuleIds: (await dnr[`get${which}Rules`]()).map((r: { id: number }) => r.id) }));
    const outcome = (url: string, type = 'script', initiator?: string) => t.attempt(() => dnr.testMatchOutcome({ url, type, ...(initiator ? { initiator } : {}) }));
    await clear();
    await update({
      addRules: [
        { id: 1, priority: 1, action: { type: 'block' }, condition: { urlFilter: '||a.test' } },
        { id: 2, priority: 2, action: { type: 'allow' }, condition: { urlFilter: '||a.test/allowed' } },
        { id: 3, priority: 1, action: { type: 'upgradeScheme' }, condition: { urlFilter: '|http://b.test' } },
        { id: 4, priority: 3, action: { type: 'allowAllRequests' }, condition: { urlFilter: '||c.test', resourceTypes: ['main_frame', 'sub_frame'] } },
        { id: 5, priority: 1, action: { type: 'block' }, condition: { urlFilter: '||cdn.test' } },
        { id: 6, priority: 1, action: { type: 'redirect', redirect: { extensionPath: '/page.html' } }, condition: { urlFilter: '||d.test' } },
      ],
    });
    await outcome('https://a.test/x');
    await outcome('https://a.test/allowed');
    await outcome('http://b.test/x');
    await outcome('https://b.test/x');
    await outcome('https://c.test/', 'main_frame');
    await outcome('https://d.test/x');
    await dnr[`get${which}Rules`]();
    // Header changes: each operation on request and response headers.
    const modify = async (action: Record<string, unknown>) => {
      await clear();
      await t.attempt(() => update({ addRules: [{ id: 1, action: { type: 'modifyHeaders', ...action }, condition: { urlFilter: '||a.test' } }] }));
      await outcome('https://a.test/x');
    };
    for (const operation of ['set', 'append', 'remove']) {
      const value = operation === 'remove' ? {} : { value: '1' };
      await modify({ requestHeaders: [{ header: 'x-a', operation, ...value }] });
      await modify({ responseHeaders: [{ header: 'x-a', operation, ...value }] });
    }
    await modify({ requestHeaders: [{ header: 'x-a', operation: 'set', value: '1' }], responseHeaders: [{ header: 'x-b', operation: 'remove' }] });
    await modify({ requestHeaders: [{ header: 'x-a', operation: 'set', regexFilter: 'a', regexSubstitution: 'b' }] });
    await modify({ responseHeaders: [{ header: 'x-a', operation: 'set', regexFilter: 'a', regexSubstitution: 'b', regexOptions: { matchAll: true } }] });
    await modify({ requestHeaders: [{ header: 'x-a', operation: 'remove', regexFilter: 'a' }] });
    // A response header condition with excluded values, in excludedResponseHeaders.
    await clear();
    await t.attempt(() => update({ addRules: [{ id: 1, action: { type: 'block' }, condition: { urlFilter: '||a.test', excludedResponseHeaders: [{ header: 'x-a', excludedValues: ['one'] }] } }] }));
    await clear();
  }
});

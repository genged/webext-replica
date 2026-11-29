import { defineCase } from '../../harness/case.js';

/** Rules Chrome refuses, and the order of its checks. A refused update changes nothing. */
export default defineCase('declarativeNetRequest/validation', async (chrome, t) => {
  const dnr = chrome.declarativeNetRequest;
  const clear = () =>
    t.quiet(async () => {
      await dnr.updateSessionRules({ removeRuleIds: (await dnr.getSessionRules()).map((r) => r.id) });
      await dnr.updateDynamicRules({ removeRuleIds: (await dnr.getDynamicRules()).map((r) => r.id) });
    });
  const add = async (rule: Record<string, unknown>) => {
    await clear();
    await t.attempt(() => dnr.updateSessionRules({ addRules: [{ id: 1, action: { type: 'block' }, condition: { urlFilter: 'x' }, ...rule } as any] }));
  };
  const when = (condition: Record<string, unknown>) => add({ condition });
  const act = (action: Record<string, unknown>, condition: Record<string, unknown> = { urlFilter: 'x' }) => add({ action, condition });

  await when({});
  await add({ priority: 0 });
  for (const urlFilter of ['', '||*', 'é', '**']) await when({ urlFilter });
  // Empty lists, for every list condition.
  for (const k of ['initiatorDomains', 'excludedInitiatorDomains', 'requestDomains', 'excludedRequestDomains', 'topDomains', 'excludedTopDomains', 'domains', 'excludedDomains', 'resourceTypes', 'excludedResourceTypes', 'requestMethods', 'excludedRequestMethods', 'tabIds', 'excludedTabIds', 'responseHeaders', 'excludedResponseHeaders']) await when({ [k]: [] });
  // Domains that aren't lowercase ASCII.
  for (const k of ['initiatorDomains', 'excludedInitiatorDomains', 'requestDomains', 'excludedRequestDomains', 'topDomains', 'excludedTopDomains', 'domains', 'excludedDomains']) await when({ [k]: ['é.test'] });
  await when({ requestDomains: ['A.test'] });
  // Overlaps and pairs.
  await when({ resourceTypes: ['script'], excludedResourceTypes: ['script'] });
  await when({ requestMethods: ['get'], excludedRequestMethods: ['get'] });
  await when({ tabIds: [1], excludedTabIds: [1] });
  await when({ domains: ['a.test'], initiatorDomains: ['a.test'] });
  await when({ excludedDomains: ['a.test'], excludedInitiatorDomains: ['a.test'] });
  await when({ excludedResourceTypes: ['main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping', 'csp_report', 'media', 'websocket', 'webtransport', 'webbundle', 'other'] });
  await when({ domainType: 'nope' });
  await when({ responseHeaders: [{ header: '' }] });
  await when({ responseHeaders: [{ header: 'bad name' }] });
  await when({ responseHeaders: [{ header: 'x-a', values: [] }] });
  await when({ responseHeaders: [{ header: 'x-a', values: ['bad\nvalue'] }] });
  await when({ responseHeaders: [{ header: 'x-a' }], excludedResponseHeaders: [{ header: 'x-a' }] });
  await when({ responseHeaders: [{ header: 'x-a', values: ['1'] }], excludedResponseHeaders: [{ header: 'X-A', values: ['2'] }] });
  // Tab conditions are for session rules only.
  for (const k of ['tabIds', 'excludedTabIds']) {
    await clear();
    await t.attempt(() => dnr.updateDynamicRules({ addRules: [{ id: 1, action: { type: 'block' }, condition: { [k]: [1] } } as any] }));
  }

  // Actions.
  await act({ type: 'allowAllRequests' });
  await act({ type: 'allowAllRequests' }, { resourceTypes: ['script'] });
  await act({ type: 'allowAllRequests' }, { resourceTypes: ['main_frame', 'sub_frame'] });
  const redirect = (r: Record<string, unknown>, condition?: Record<string, unknown>) => act({ type: 'redirect', redirect: r }, condition);
  await redirect({});
  await redirect({ url: 'nope' });
  await redirect({ url: 'javascript:alert(1)' });
  await redirect({ extensionPath: 'no-slash' });
  await redirect({ extensionPath: '/ok', url: 'https://a.test/' });
  await redirect({ regexSubstitution: 'https://a.test/\\1' });
  await redirect({ regexSubstitution: 'https://a.test/\\1' }, { regexFilter: 'x' });
  await redirect({ regexSubstitution: 'https://a.test/\\1' }, { regexFilter: '(x)' });
  await redirect({ regexSubstitution: '' }, { regexFilter: '(x)' });
  await redirect({ transform: {} });
  await redirect({ transform: { scheme: 'javascript' } });
  await redirect({ transform: { scheme: 'ftp' } });
  await redirect({ transform: { port: 'abc' } });
  await redirect({ transform: { port: '70000' } });
  await redirect({ transform: { query: 'a=b' } });
  await redirect({ transform: { fragment: 'f' } });
  await redirect({ transform: { query: '?a=b', queryTransform: { removeParams: ['c'] } } });
  const modify = (a: Record<string, unknown>) => act({ type: 'modifyHeaders', ...a });
  await modify({});
  await modify({ requestHeaders: [] });
  await modify({ responseHeaders: [] });
  await modify({ requestHeaders: [{ header: '', operation: 'remove' }] });
  await modify({ requestHeaders: [{ header: 'bad name', operation: 'remove' }] });
  await modify({ requestHeaders: [{ header: 'x-a', operation: 'set' }] });
  await modify({ requestHeaders: [{ header: 'x-a', operation: 'remove', value: '1' }] });
  await modify({ requestHeaders: [{ header: 'x-a', operation: 'append', value: '1' }] });
  await modify({ requestHeaders: [{ header: 'cookie', operation: 'append', value: '1' }] });
  // Which request headers can be appended to (one note: each is an update like the one above).
  const appendable: string[] = [];
  for (const header of ['accept', 'accept-charset', 'accept-encoding', 'accept-language', 'access-control-request-headers', 'access-control-request-method', 'authorization', 'cache-control', 'connection', 'content-encoding', 'content-language', 'content-type', 'cookie', 'cookie2', 'date', 'dnt', 'expect', 'forwarded', 'from', 'host', 'if-match', 'if-modified-since', 'if-none-match', 'keep-alive', 'origin', 'pragma', 'prefer', 'proxy-authorization', 'range', 'referer', 'sec-fetch-mode', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'user-agent', 'via', 'want-digest', 'warning', 'x-forwarded-for', 'x-requested-with', 'Accept']) {
    await t.quiet(async () => {
      try {
        await dnr.updateSessionRules({ removeRuleIds: [1], addRules: [{ id: 1, action: { type: 'modifyHeaders', requestHeaders: [{ header, operation: 'append', value: '1' }] }, condition: { urlFilter: 'x' } } as any] });
        appendable.push(header);
      } catch {
        // not appendable
      }
    });
  }
  t.record('appendable request headers', appendable);
  await modify({ requestHeaders: [{ header: 'x-a', operation: 'set', value: 'bad\nvalue' }] });
  await modify({ responseHeaders: [{ header: 'x-a', operation: 'append', value: '1' }] });
  await act({ type: 'modifyHeaders', requestHeaders: [{ header: 'x-a', operation: 'remove' }] }, { responseHeaders: [{ header: 'x-b' }] });

  // All or nothing, removals included; which of two bad rules is reported.
  await clear();
  const ok = (id: number) => ({ id, action: { type: 'block' }, condition: { urlFilter: 'x' } }) as any;
  await dnr.updateSessionRules({ addRules: [ok(1)] });
  await t.attempt(() => dnr.updateSessionRules({ removeRuleIds: [1], addRules: [ok(2), { ...ok(3), condition: { urlFilter: '' } }] }));
  await dnr.getSessionRules();
  await t.attempt(() => dnr.updateSessionRules({ addRules: [{ ...ok(4), condition: { urlFilter: '' } }, ok(1), ok(0)] }));
  await t.attempt(() => dnr.updateSessionRules({ addRules: [ok(5), ok(5)] }));
  await dnr.updateSessionRules({ removeRuleIds: [1], addRules: [ok(1)] });
  await dnr.getSessionRules();
  await clear();
});

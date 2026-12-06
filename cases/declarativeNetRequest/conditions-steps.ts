import type { CaseContext } from '../../harness/case.js';

type Condition = chrome.declarativeNetRequest.RuleCondition;
type Request = Record<string, unknown>;

/**
 * Every rule condition, each against requests that differ only in what the condition reads.
 *
 * The steps of declarativeNetRequest/conditions, for session or dynamic rules (conditions-dynamic).
 */
export const conditionsSteps = (which: 'Session' | 'Dynamic') => async (chrome: typeof globalThis.chrome, t: CaseContext) => {
  const update = `update${which}Rules` as const;
  const get = `get${which}Rules` as const;
  const dnr = chrome.declarativeNetRequest;
  const clear = () => t.quiet(async () => dnr[update]({ removeRuleIds: (await dnr[get]()).map((r) => r.id) }));
  const check = async (condition: Record<string, unknown>, ...requests: Request[]) => {
    await clear();
    await t.attempt(() => dnr[update]({ addRules: [{ id: 1, action: { type: 'block' }, condition: condition as Condition } as any] }));
    for (const r of requests) await t.attempt(() => dnr.testMatchOutcome({ url: 'https://cdn.test/x.js', type: 'script', ...r } as any));
  };

  // Who started the request.
  const from = (...hosts: string[]): Request[] => [{}, ...hosts.map((h) => ({ initiator: `https://${h}` }))];
  await check({ initiatorDomains: ['a.test'] }, ...from('a.test', 'sub.a.test', 'nota.test', 'b.test'));
  await check({ excludedInitiatorDomains: ['a.test'] }, ...from('a.test', 'sub.a.test', 'b.test'));
  await check({ initiatorDomains: ['a.test'], excludedInitiatorDomains: ['sub.a.test'] }, ...from('a.test', 'sub.a.test', 'x.sub.a.test'));
  await check({ initiatorDomains: ['sub.a.test'], excludedInitiatorDomains: ['a.test'] }, ...from('a.test', 'sub.a.test'));
  await check({ domains: ['a.test'] }, ...from('a.test', 'b.test'));
  await check({ excludedDomains: ['a.test'] }, ...from('a.test', 'b.test'));

  // Where it goes.
  await check({ requestDomains: ['cdn.test'] }, {}, { url: 'https://sub.cdn.test/' }, { url: 'https://notcdn.test/' }, { url: 'https://CDN.test/' });
  await check({ excludedRequestDomains: ['cdn.test'] }, {}, { url: 'https://sub.cdn.test/' }, { url: 'https://other.test/' });
  await check({ requestDomains: ['cdn.test'], excludedRequestDomains: ['sub.cdn.test'] }, {}, { url: 'https://sub.cdn.test/' });
  await check({ requestDomains: ['sub.cdn.test'], excludedRequestDomains: ['cdn.test'] }, {}, { url: 'https://sub.cdn.test/' });
  await check({ requestDomains: ['cdn.test'], excludedRequestDomains: ['cdn.test'] }, {}, { url: 'https://sub.cdn.test/' });
  await check({ requestDomains: ['CDN.test'] }, {});
  await check({ requestDomains: ['127.0.0.1'] }, { url: 'http://127.0.0.1/' }, { url: 'http://1.127.0.0.1.test/' });

  // First or third party: by site, private suffixes included, or by origin?
  for (const domainType of ['firstParty', 'thirdParty']) {
    await check({ domainType }, ...from('cdn.test', 'b.test'),
      { url: 'https://x.example.co.uk/', initiator: 'https://y.example.co.uk' },
      { url: 'https://x.github.io/', initiator: 'https://y.github.io' },
      { url: 'http://cdn.test/', initiator: 'https://cdn.test' });
  }

  // The top-level page.
  await check({ topDomains: ['a.test'] }, {}, { topUrl: 'https://a.test/' }, { topUrl: 'https://sub.a.test/' }, { topUrl: 'https://b.test/' }, { initiator: 'https://a.test' });
  await check({ excludedTopDomains: ['a.test'] }, {}, { topUrl: 'https://a.test/' }, { topUrl: 'https://b.test/' }, { initiator: 'https://a.test' });

  await check({ topDomains: ['a.test'] }, { topUrl: 'https://b.test/', initiator: 'https://a.test' }, { type: 'main_frame', url: 'https://a.test/' });
  await check({ topDomains: ['a.test'], resourceTypes: ['main_frame'] }, { type: 'main_frame', url: 'https://a.test/' }, { type: 'main_frame', url: 'https://a.test/', initiator: 'https://b.test' });
  await check({ topDomains: ['sub.a.test'], excludedTopDomains: ['a.test'] }, { topUrl: 'https://sub.a.test/' });

  // The tab.
  await check({ tabIds: [5] }, {}, { tabId: 5 }, { tabId: 6 }, { tabId: -1 });
  await check({ excludedTabIds: [5] }, {}, { tabId: 5 }, { tabId: 6 }, { tabId: -1 });
  await check({ tabIds: [-1] }, {}, { tabId: 5 }, { tabId: -1 });

  // The type.
  await check({}, {}, { type: 'main_frame' }, { type: 'sub_frame' });
  await check({ excludedResourceTypes: ['script'] }, {}, { type: 'image' }, { type: 'main_frame' });
  await check({ excludedResourceTypes: [] }, {}, { type: 'main_frame' });
  await check({ resourceTypes: ['image', 'main_frame'] }, {}, { type: 'image' }, { type: 'main_frame' });

  // The method: one that isn't HTTP's.
  await check({ requestMethods: ['post'] }, { method: 'post' }, { method: 'post', url: 'wss://cdn.test/', type: 'websocket' });
  await check({ excludedRequestMethods: ['post'] }, {}, { method: 'post' }, { url: 'wss://cdn.test/', type: 'websocket' });
  await check({ requestMethods: ['get'] }, { url: 'wss://cdn.test/', type: 'websocket' }, { method: 'get', url: 'wss://cdn.test/', type: 'websocket' }, { type: 'websocket' });
  await check({ excludedRequestMethods: ['get'] }, {}, { method: 'get', url: 'wss://cdn.test/', type: 'websocket' });

  // The response's headers.
  const headers = (responseHeaders: unknown): Request => ({ responseHeaders });
  const sent = [{}, headers({}), headers({ 'x-a': ['one'] }), headers({ 'X-A': ['ONE'] }), headers({ 'x-a': ['two', 'one'] }), headers({ 'x-a': ['one, two'] }), headers({ 'x-a': [] }), headers({ 'x-b': ['one'] })];
  await check({ responseHeaders: [{ header: 'x-a' }] }, ...sent);
  await check({ responseHeaders: [{ header: 'X-A', values: ['one'] }] }, ...sent);
  await check({ responseHeaders: [{ header: 'x-a', values: ['o*'] }] }, ...sent, headers({ 'x-a': ['xo'] }));
  await check({ responseHeaders: [{ header: 'x-a', values: ['?ne'] }] }, headers({ 'x-a': ['one'] }), headers({ 'x-a': ['ne'] }), headers({ 'x-a': ['xone'] }));
  await check({ responseHeaders: [{ header: 'x-a', excludedValues: ['one'] }] }, ...sent);
  await check({ responseHeaders: [{ header: 'x-a', values: ['t*'], excludedValues: ['one'] }] }, ...sent);
  await check({ responseHeaders: [{ header: 'x-a' }, { header: 'x-b' }] }, headers({ 'x-b': ['1'] }), headers({ 'x-c': ['1'] }));
  await check({ excludedResponseHeaders: [{ header: 'x-a' }] }, ...sent);
  await check({ excludedResponseHeaders: [{ header: 'x-a', values: ['one'] }] }, ...sent);
  await check({ responseHeaders: [{ header: 'x-a' }], excludedResponseHeaders: [{ header: 'x-b' }] }, headers({ 'x-a': ['1'] }), headers({ 'x-a': ['1'], 'x-b': ['1'] }));
  await check({ responseHeaders: [{ header: 'x-a' }] }, headers({ 'x-a': 'one' }), headers({ 'x-a': [1] }), headers({ '': ['one'] }), headers({ 'bad name': ['one'] }),
    headers({ 'x-a': ['a b'] }), headers({ 'x-a': ['a,b'] }), headers({ 'x-a': [''] }), headers({ 'x-a': [' a'] }), headers({ 'x-a': ['a\nb'] }), headers({ 'x-a': ['a;b="c"'] }), headers({ 'x-a': null }));
  await check({ responseHeaders: [{ header: 'x-a', values: [] }] }, headers({ 'x-a': ['one'] }), headers({ 'x-b': ['one'] }));
  await check({ responseHeaders: [{ header: 'x-a', values: ['one'] }, { header: 'x-a', values: ['two'] }] }, headers({ 'x-a': ['two'] }));

  // urlFilter syntax, and case.
  const urls = (...list: string[]): Request[] => list.map((url) => ({ url }));
  await check({ urlFilter: 'X.JS' }, {});
  await check({ urlFilter: 'X.JS', isUrlFilterCaseSensitive: true }, {}, { url: 'https://cdn.test/X.JS' });
  await check({ urlFilter: '||cdn.test^' }, ...urls('https://cdn.test/', 'https://cdn.test:8080/', 'https://a.cdn.test/', 'https://acdn.test/', 'https://cdn.test.evil/', 'https://evil.test/?cdn.test/'));
  await check({ urlFilter: '||test/x' }, ...urls('https://cdn.test/x', 'https://cdntest/x'));
  await check({ urlFilter: '|https://cdn' }, {}, ...urls('http://cdn.test/', 'http://a.test/?https://cdn'));
  await check({ urlFilter: 'x.js|' }, {}, ...urls('https://cdn.test/x.js?y', 'https://cdn.test/x.jsx'));
  await check({ urlFilter: 'a*b^c' }, ...urls('https://cdn.test/a1b/c', 'https://cdn.test/ab?c', 'https://cdn.test/ab-c', 'https://cdn.test/ab%c', 'https://cdn.test/abc', 'https://cdn.test/ab_c', 'https://cdn.test/ab.c'));
  await check({ urlFilter: 'x.js^' }, {}, ...urls('https://cdn.test/x.js#frag'));
  await check({ urlFilter: '*' }, {});
  await check({ urlFilter: 'x.js#frag' }, ...urls('https://cdn.test/x.js#frag'));

  // Requests testMatchOutcome refuses.
  await check({ urlFilter: 'x' }, { url: 'nope' }, { initiator: 'nope' }, { topUrl: 'nope' }, { tabId: -2 }, { initiator: 'https://a.test/path?q' }, { initiator: '' }, { method: 'get', type: 'websocket' });
  await clear();
};

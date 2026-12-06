import type { CaseContext } from '../../harness/case.js';

/**
 * Where redirect rules send real page loads: URL transforms, regex substitutions, the request's own URL.
 *
 * The steps of declarativeNetRequest/redirects, for session or dynamic rules (redirects-dynamic).
 */
export const redirectsSteps = (which: 'Session' | 'Dynamic') => async (chrome: typeof globalThis.chrome, t: CaseContext) => {
  const update = `update${which}Rules` as const;
  const get = `get${which}Rules` as const;
  const dnr = chrome.declarativeNetRequest;
  const clear = () => t.quiet(async () => dnr[update]({ removeRuleIds: (await dnr[get]()).map((r) => r.id) }));
  await clear();
  const win = await t.createWindow();
  t.listen(chrome.webRequest.onBeforeRedirect as any, { urls: ['http://*/*'], types: ['main_frame'] });
  const load = async (redirect: Record<string, unknown>, condition: Record<string, unknown>, path: string) => {
    await clear();
    await dnr[update]({ addRules: [{ id: 1, action: { type: 'redirect', redirect }, condition: { resourceTypes: ['main_frame'], ...condition } } as any] });
    const tab = await t.quiet(async () => {
      const x = await chrome.tabs.create({ windowId: win.id, url: t.url('from.test', path), active: false });
      return x;
    });
    await t.wait(1000);
    t.record('ends at', (await t.quiet(() => chrome.tabs.get(tab.id!))).url);
    await t.quiet(() => chrome.tabs.remove(tab.id!));
  };
  const from = { urlFilter: '||from.test' };
  const transform = (x: Record<string, unknown>, path = '/a?x=1&y=2&x=3#f') => load({ transform: x }, from, path);
  await transform({});
  await transform({ host: 'to.test' });
  await transform({ host: 'to.test', path: '/new path' });
  await transform({ host: 'to.test', path: '' });
  await transform({ host: 'to.test', query: '' });
  await transform({ host: 'to.test', query: '?q=1' });
  await transform({ host: 'to.test', fragment: '' });
  await transform({ host: 'to.test', fragment: '#g' });
  await transform({ host: 'to.test', port: '8080' });
  await transform({ host: 'to.test', username: 'u', password: 'p' });
  await transform({ host: 'to.test', queryTransform: { removeParams: ['x'] } });
  await transform({ host: 'to.test', queryTransform: { removeParams: ['x', 'y'] } });
  await transform({ host: 'to.test', queryTransform: { addOrReplaceParams: [{ key: 'x', value: 'n w' }, { key: 'z', value: '&' }] } });
  await transform({ host: 'to.test', queryTransform: { addOrReplaceParams: [{ key: 'x', value: '8' }, { key: 'x', value: '9' }, { key: 'x', value: '10' }] } });
  await transform({ host: 'to.test', queryTransform: { addOrReplaceParams: [{ key: 'y', value: '7', replaceOnly: true }, { key: 'z', value: '7', replaceOnly: true }] } });
  await transform({ queryTransform: { removeParams: ['x'] } });
  await transform({ queryTransform: { removeParams: ['absent'] } });
  const regex = (regexSubstitution: string, regexFilter: string, path = '/a/b') => load({ regexSubstitution }, { regexFilter }, path);
  await regex('http://to.test/\\2/\\1', '^http://from\\.test/(.*)/(.*)$');
  await regex('http://to.test/\\0', '^http://from.test/a');
  await regex('to', 'from');
  await regex('\\1', '^http://from.test/(.*)$');
  // Two rules that send a page back and forth.
  await clear();
  await dnr[update]({ addRules: [['from', 'to'], ['to', 'from']].map(([a, b], i) => ({ id: i + 1, action: { type: 'redirect', redirect: { transform: { host: `${b}.test` } } }, condition: { urlFilter: `||${a}.test`, resourceTypes: ['main_frame'] } })) as any });
  t.listen(chrome.webRequest.onErrorOccurred as any, { urls: ['http://*/*'], types: ['main_frame'] });
  const tab = await t.quiet(() => chrome.tabs.create({ windowId: win.id, url: t.url('from.test'), active: false }));
  await t.wait(1000);
  t.record('ends at', (await t.quiet(() => chrome.tabs.get(tab.id!))).url);
  await clear();
};

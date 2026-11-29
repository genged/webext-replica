import { expect, test } from 'vitest';
import { UnverifiedError, createReplica, type ReplicaOptions } from '../../src/index.js';

const OPTION = 'declarativeNetRequest.regexFilter';
const block = (condition: object) => ({ id: 1, action: { type: 'block' }, condition: { resourceTypes: ['main_frame'], ...condition } }) as any;
const request = (url: string) => ({ url, type: 'main_frame' }) as any;

function setup(options: ReplicaOptions = {}, staticRule?: object) {
  const rule_resources = staticRule ? [{ id: 'rules', enabled: true, path: 'rules.json' }] : [];
  const manifest = { manifest_version: 3, name: 'x', version: '1', permissions: ['declarativeNetRequest', 'tabs'], declarative_net_request: { rule_resources } } as any;
  const r = createReplica({ manifest, ...options });
  if (staticRule) r.browser.rules!.static[0].rules = [block(staticRule)];
  return { r, dnr: r.chrome.declarativeNetRequest };
}

test.each(['updateSessionRules', 'updateDynamicRules'] as const)('%s needs the opt-in for a regex, and changes nothing without it', async (update) => {
  const { dnr } = setup();
  await dnr[update]({ addRules: [block({ urlFilter: 'old' })] });
  const error = await dnr[update]({ removeRuleIds: [1], addRules: [block({ regexFilter: 'new' })] }).catch((e: Error) => e);
  expect(error).toBeInstanceOf(UnverifiedError);
  expect((error as Error).message).toMatch(/2KB[\s\S]*allowUnverified: \['declarativeNetRequest\.regexFilter'\]/);
  const rules = await (update === 'updateSessionRules' ? dnr.getSessionRules() : dnr.getDynamicRules());
  expect(rules.map((x) => x.condition.urlFilter)).toEqual(['old']);
});

test.each([[[OPTION]], [['declarativeNetRequest']], ['*' as const]])('regexes work with allowUnverified: %j', async (allowUnverified) => {
  const { dnr } = setup({ allowUnverified });
  await dnr.updateSessionRules({ addRules: [block({ regexFilter: '^https://a\\.' })] });
  expect((await dnr.testMatchOutcome(request('https://a.test/'))).matchedRules).toHaveLength(1);
  expect((await dnr.testMatchOutcome(request('https://b.test/'))).matchedRules).toHaveLength(0);
  expect(await dnr.isRegexSupported({ regex: 'a' })).toEqual({ isSupported: true });
});

test("what Chrome is recorded refusing gets Chrome's answer without the opt-in", async () => {
  const { dnr } = setup();
  expect(await dnr.isRegexSupported({ regex: '(?=x)x' })).toEqual({ isSupported: false, reason: 'syntaxError' });
  await expect(dnr.updateSessionRules({ addRules: [block({ regexFilter: '(?=x)x' })] })).rejects.toThrow('Rule with id 1 specifies an incorrect value for the "regexFilter" key.');
  await expect(dnr.isRegexSupported({ regex: '[a-z]{200}' })).rejects.toThrow(UnverifiedError);
});

test("opting in doesn't evaluate syntax that only RE2 has", async () => {
  const { dnr } = setup({ allowUnverified: [OPTION] });
  await expect(dnr.isRegexSupported({ regex: '(?i)abc' })).rejects.toThrow(/RE2/);
});

test('a static regex rule needs the opt-in only when a request gets to its regex', async () => {
  const { dnr } = setup({}, { regexFilter: 'x', requestDomains: ['a.test'] });
  expect((await dnr.testMatchOutcome(request('https://b.test/x'))).matchedRules).toEqual([]);
  await expect(dnr.testMatchOutcome(request('https://a.test/x'))).rejects.toThrow(UnverifiedError);
});

test('a page load that gets to a static regex is reported, so the test fails', async () => {
  const load = async (options: ReplicaOptions) => {
    const { r } = setup(options, { regexFilter: 'x', requestDomains: ['a.test'] });
    const win = await r.seed.window();
    await r.chrome.tabs.create({ windowId: win.id, url: 'https://a.test/x' });
    await r.settle();
    return r.listenerErrors().map((e) => e.error);
  };
  expect(await load({})).toEqual([expect.any(UnverifiedError)]);
  expect(await load({ allowUnverified: [OPTION] })).toEqual([]);
});

test('rules without a regex need no opt-in', async () => {
  const { dnr } = setup();
  await dnr.updateSessionRules({ addRules: [block({ urlFilter: '||a.test' })] });
  expect((await dnr.testMatchOutcome(request('https://a.test/'))).matchedRules).toHaveLength(1);
});

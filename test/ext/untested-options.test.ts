/**
 * The check of untested options (Browser.checkOptions). It runs against a list given here,
 * not untested-options.json, which shrinks as cases are recorded: the rules are what's tested.
 */
import { describe, expect, test } from 'vitest';
import { UnsupportedError, UnverifiedError, chromeVersion, createReplica, replica, type ReplicaOptions } from '../../src/index.js';
import { UnverifiedOptionsError, UNTESTED_URL } from '../../src/errors.js';
import type { BrowserOptions } from '../../src/fake/browser.js';
import { declaredOptions, functionSchema, shortName } from '../../src/fake/options.js';
import { blockedFailure } from '../../src/runner.js';
import { parseSpec } from '../../tools/gen-status.js';

const GAPS: Record<string, string[]> = {
  'tabs.create': ['createProperties.active', 'createProperties.pinned'],
  'tabs.query': ['queryInfo.url', 'queryInfo.status=unloaded'],
  'tabs.reload': ['reloadProperties', 'reloadProperties.bypassCache'],
  'windows.create': ['createData.type=popup', 'createData.width'],
  'declarativeNetRequest.updateSessionRules': ['options.addRules[].condition.resourceTypes[]=script', 'options.addRules[].condition.tabIds'],
  'declarativeNetRequest.updateDynamicRules': ['options.addRules[].condition.regexFilter'],
  'types.ChromeSetting.set': ['details.scope'],
  'contentSettings.ContentSetting.set': ['details.secondaryPattern'],
  'contextMenus.create': ['createProperties.contexts[]=link'],
  'action.setIcon': ['details.tabId'],
  'storage.StorageArea.get': ['keys'],
};

const manifest = {
  manifest_version: 3,
  name: 'x',
  version: '1',
  permissions: ['tabs', 'storage', 'contextMenus', 'declarativeNetRequest', 'privacy', 'contentSettings'],
  action: {},
} as const;

/** A replica whose untested options are GAPS (and `ignored`), opted in to `allow`. */
function setup(allow?: ReplicaOptions['allowUnverified'], ignored: BrowserOptions['ignoredOptions'] = {}) {
  const r = createReplica({ manifest: manifest as any, allowUnverified: allow });
  Object.assign(r.browser.options, { untestedOptions: GAPS, ignoredOptions: ignored });
  return r;
}

/** The error a call throws (synchronously, as Chrome's argument errors are), or undefined. */
function thrown(call: () => unknown): Error | undefined {
  try {
    const p = call() as Promise<unknown> | undefined;
    p?.catch?.(() => {});
  } catch (e) {
    return e as Error;
  }
  return undefined;
}

const optionsOf = (e: Error | undefined) => (e instanceof UnverifiedOptionsError ? e.options : e && `not an option error: ${e.message}`);

test('the list names real options', () => {
  for (const [key, options] of Object.entries(GAPS)) {
    const f = functionSchema(key.replace('StorageArea', 'local').replace('types.ChromeSetting', 'privacy.network.networkPredictionEnabled').replace('ContentSetting', 'cookies'))!;
    expect(f.key, key).toBe(key);
    for (const o of options) expect(declaredOptions(f).has(o), `${key} ${o}`).toBe(true);
  }
});

test('the error names the option and the opt-in to copy', async () => {
  const r = setup();
  const e = thrown(() => r.chrome.windows.create({ width: 400 }));
  expect(e).toBeInstanceOf(UnverifiedError);
  expect(e!.name).toBe('UnverifiedError');
  expect(e!.message).toBe(
    `chrome.windows.create is verified in webext-replica (Chrome ${chromeVersion}), but not with this option: width\n` +
      `  No recording shows what Chrome does with it, so the replica's answer may be wrong. See ${UNTESTED_URL}\n` +
      `  Allow with: replica({ allowUnverified: ['windows.create:width'] })`,
  );
  expect(optionsOf(thrown(() => r.chrome.windows.create({ type: 'popup', width: 400 })))).toEqual(['windows.create:type=popup', 'windows.create:width']);
  expect(thrown(() => r.chrome.windows.create({ type: 'popup', width: 400 }))!.message).toContain('but not with these options: type=popup, width\n  No recording shows what Chrome does with them');
  // Tested options and values need nothing.
  expect(thrown(() => r.chrome.windows.create({ type: 'normal', height: 400 }))).toBeUndefined();
  r.takeBlocked();
});

describe('opting in', () => {
  const call = (r: ReturnType<typeof setup>) => thrown(() => r.chrome.windows.create({ type: 'popup', width: 400 }));
  test.each([
    ['the names the error gives', ['windows.create:type=popup', 'windows.create:width']],
    ['the option, for all its values', ['windows.create:type', 'windows.create:width']],
    ['the path npm run options prints', ['windows.create:createData.type=popup', 'windows.create:createData.width']],
    ['the parameter, for everything in it', ['windows.create:createData']],
    ['the function', ['windows.create']],
    ['the namespace', ['windows']],
    ['the namespace with .*', ['windows.*']],
    ['everything', '*' as const],
  ])('%s', (_, allow) => {
    expect(call(setup(allow))).toBeUndefined();
  });

  test.each([
    ['one of two', ['windows.create:width'], ['windows.create:type=popup']],
    ['another value', ['windows.create:type=normal', 'windows.create:width'], ['windows.create:type=popup']],
    ['a name that only starts the same', ['windows.create:typ', 'windows.create:wid', 'windows.creat', 'windows.create:'], ['windows.create:type=popup', 'windows.create:width']],
    ['another function', ['windows.update'], ['windows.create:type=popup', 'windows.create:width']],
  ])("%s isn't enough", (_, allow, still) => {
    const r = setup(allow);
    expect(optionsOf(call(r))).toEqual(still);
    r.takeBlocked();
  });

  test('names that worked before keep working', async () => {
    // A function's name covers names after it, like this one from before option checks.
    const r = setup(['permissions.addHostAccessRequest']);
    expect(r.browser.allowed('permissions.addHostAccessRequest:noHostPermissions')).toBe(true);
    expect(setup(['declarativeNetRequest']).browser.allowed('declarativeNetRequest.regexFilter')).toBe(true);
  });
});

describe('what the check finds', () => {
  test('nested options and arrays: the path without [], each enum value in an array', () => {
    const r = setup();
    const rule = (condition: object) => ({ id: 1, action: { type: 'block' }, condition: { urlFilter: 'x', ...condition } }) as any;
    const update = (condition: object) => thrown(() => r.chrome.declarativeNetRequest.updateSessionRules({ addRules: [rule(condition)] }));
    expect(optionsOf(update({ resourceTypes: ['image', 'script'], tabIds: [1] }))).toEqual([
      'declarativeNetRequest.updateSessionRules:addRules.condition.resourceTypes=script',
      'declarativeNetRequest.updateSessionRules:addRules.condition.tabIds',
    ]);
    expect(update({ resourceTypes: ['image'] })).toBeUndefined();
    expect(update({ tabIds: [] })).toBeDefined(); // an empty array uses the option
    const allowed = setup(['declarativeNetRequest.updateSessionRules:addRules.condition']);
    Object.assign(allowed.browser.options, { untestedOptions: GAPS });
    expect(thrown(() => allowed.chrome.declarativeNetRequest.updateSessionRules({ addRules: [rule({ resourceTypes: ['script'], tabIds: [1] })] }))).toBeUndefined();
    r.takeBlocked();
  });

  test('an option inside an untested one is named by the outer one, which allows both', () => {
    const r = setup(['tabs.reload:bypassCache']);
    expect(optionsOf(thrown(() => r.chrome.tabs.reload(1, { bypassCache: true })))).toEqual(['tabs.reload:reloadProperties']);
    expect(thrown(() => setup(['tabs.reload:reloadProperties']).chrome.tabs.reload(1, { bypassCache: true }))).not.toBeInstanceOf(UnverifiedError);
    r.takeBlocked();
  });

  test('shared types: the name is the function as called', () => {
    const r = setup(['privacy.network.networkPredictionEnabled.set:scope']);
    const set = (setting: any) => thrown(() => setting.set({ value: false, scope: 'regular' }));
    expect(set(r.chrome.privacy.network.networkPredictionEnabled)).toBeUndefined();
    expect(optionsOf(set(r.chrome.privacy.services.searchSuggestEnabled))).toEqual(['privacy.services.searchSuggestEnabled.set:scope']);
    expect(set(setup(['privacy']).chrome.privacy.services.searchSuggestEnabled)).toBeUndefined();
    expect(optionsOf(thrown(() => r.chrome.storage.local.get('k')))).toEqual(['storage.local.get:keys']);
    expect(thrown(() => setup(['storage.local.get:keys']).chrome.storage.sync.get('k'))).toBeInstanceOf(UnverifiedError);
    r.takeBlocked();
  });

  test('skipped optional arguments, and callbacks', () => {
    const r = setup();
    expect(thrown(() => r.chrome.tabs.reload())).toBeUndefined();
    expect(thrown(() => r.chrome.tabs.reload(1))).not.toBeInstanceOf(UnverifiedError);
    // reloadProperties without a tabId: Chrome matches it to the second parameter.
    expect(optionsOf(thrown(() => r.chrome.tabs.reload({ bypassCache: true })))).toEqual(['tabs.reload:reloadProperties']);
    // A callback-style call throws the same way, before anything runs.
    let called = false;
    expect(optionsOf(thrown(() => r.chrome.tabs.query({ url: 'https://a.test/*' }, () => (called = true))))).toEqual(['tabs.query:url']);
    expect(called).toBe(false);
    r.takeBlocked();
  });

  test('null and undefined are absent; false, defaults and {} are used', () => {
    const r = setup();
    expect(thrown(() => r.chrome.tabs.query({ url: undefined, status: null } as any))).toBeUndefined();
    expect(thrown(() => r.chrome.tabs.reload(1, null as any))).not.toBeInstanceOf(UnverifiedError);
    expect(optionsOf(thrown(() => r.chrome.tabs.create({ active: true })))).toEqual(['tabs.create:active']);
    expect(optionsOf(thrown(() => r.chrome.tabs.create({ pinned: false })))).toEqual(['tabs.create:pinned']);
    expect(optionsOf(thrown(() => r.chrome.tabs.reload(1, {})))).toEqual(['tabs.reload:reloadProperties']);
    expect(optionsOf(thrown(() => r.chrome.tabs.query({ status: 'unloaded' })))).toEqual(['tabs.query:status=unloaded']);
    expect(thrown(() => r.chrome.tabs.query({ status: 'complete' }))).toBeUndefined();
    r.takeBlocked();
  });

  test("Chrome's argument errors come first", () => {
    const r = setup();
    expect(thrown(() => r.chrome.windows.create({ width: 'wide' } as any))).toBeInstanceOf(TypeError);
    expect(thrown(() => r.chrome.windows.create({ width: 400, nope: 1 } as any))!.message).toMatch(/Unexpected property: 'nope'/);
    expect(r.takeBlocked()).toEqual([]);
  });
});

describe('a blocked call changes nothing', () => {
  test('tabs and events', async () => {
    const r = setup();
    await r.seed.window();
    const before = await r.chrome.tabs.query({});
    const created: unknown[] = [];
    r.chrome.tabs.onCreated.addListener((t) => created.push(t));
    expect(thrown(() => r.chrome.tabs.create({ url: 'https://a.test/', active: false }))).toBeInstanceOf(UnverifiedError);
    await r.settle();
    expect(await r.chrome.tabs.query({})).toEqual(before);
    expect(created).toEqual([]);
    r.takeBlocked();
  });

  test('rules, removals included', async () => {
    const r = setup();
    const dnr = r.chrome.declarativeNetRequest;
    await dnr.updateSessionRules({ addRules: [{ id: 1, action: { type: 'block' }, condition: { urlFilter: 'old' } } as any] });
    expect(thrown(() => dnr.updateSessionRules({ removeRuleIds: [1], addRules: [{ id: 2, action: { type: 'block' }, condition: { urlFilter: 'new', tabIds: [1] } } as any] }))).toBeInstanceOf(UnverifiedError);
    expect((await dnr.getSessionRules()).map((x) => x.id)).toEqual([1]);
    r.takeBlocked();
  });

  test("functions with their own checks before api(): contextMenus.create, contentSettings and privacy set, action.setIcon", async () => {
    const r = setup();
    expect(thrown(() => r.chrome.contextMenus.create({ id: 'a', title: 'A', contexts: ['link'] }))).toBeInstanceOf(UnverifiedError);
    // Nothing was made: the same ID is free.
    await new Promise<void>((resolve) => r.chrome.contextMenus.create({ id: 'a', title: 'A' }, () => resolve()));
    expect(r.chrome.runtime.lastError).toBeUndefined();
    const cookies = r.chrome.contentSettings.cookies;
    expect(optionsOf(thrown(() => cookies.set({ primaryPattern: 'https://a.test/*', secondaryPattern: 'https://b.test/*', setting: 'block' })))).toEqual(['contentSettings.cookies.set:secondaryPattern']);
    expect(await cookies.get({ primaryUrl: 'https://a.test/', secondaryUrl: 'https://b.test/' })).toEqual({ setting: 'allow' });
    const prediction = r.chrome.privacy.network.networkPredictionEnabled;
    expect(thrown(() => prediction.set({ value: false, scope: 'regular' }))).toBeInstanceOf(UnverifiedError);
    expect((await prediction.get({})).value).toBe(true);
    expect(optionsOf(thrown(() => r.chrome.action.setIcon({ path: 'icon.png', tabId: 1 })))).toEqual(['action.setIcon:tabId']);
    r.takeBlocked();
  });
});

test("a dynamic rule's regex needs only the regex opt-in", async () => {
  const rule = { id: 1, action: { type: 'block' }, condition: { regexFilter: 'a', resourceTypes: ['main_frame'] } } as any;
  const r = setup();
  expect(optionsOf(thrown(() => r.chrome.declarativeNetRequest.updateDynamicRules({ addRules: [rule] })))).toEqual(['declarativeNetRequest.regexFilter']);
  r.takeBlocked();
  const allowed = setup(['declarativeNetRequest.regexFilter']);
  await allowed.chrome.declarativeNetRequest.updateDynamicRules({ addRules: [rule] });
  expect(await allowed.chrome.declarativeNetRequest.getDynamicRules()).toHaveLength(1);
});

test('an option the replica is known to ignore fails, whatever is allowed', () => {
  const ignored = { 'tabs.query': { 'queryInfo.url': 'The replica would return every tab.' } };
  for (const allow of [undefined, ['tabs.query:url'], '*' as const]) {
    const r = setup(allow, ignored);
    const e = thrown(() => r.chrome.tabs.query({ url: 'https://a.test/*' }));
    expect(e).toBeInstanceOf(UnsupportedError);
    expect(e!.message).toBe("chrome.tabs.query:url is not supported by webext-replica\n  The replica would return every tab.\n  allowUnverified can't change this: test it in Chrome.");
    expect(r.takeBlocked()).toEqual([e]);
  }
});

test("the replica's own calls aren't checked", async () => {
  const r = setup();
  const win = await r.seed.window();
  // replica.user.openTab calls tabs.create with active, which is untested here.
  await r.user.openTab({ windowId: win.id, url: 'https://a.test/' });
  expect(r.takeBlocked()).toEqual([]);
  // The extension's own call inside a user gesture is checked.
  await expect(r.user.gesture(async () => r.chrome.tabs.create({ active: true }))).rejects.toThrow(UnverifiedError);
  expect(r.takeBlocked()).toHaveLength(1);
});

describe('blocked calls the code caught', () => {
  test('are kept until a test takes them', async () => {
    const r = setup();
    try {
      await r.chrome.windows.create({ width: 400 });
    } catch {
      // the code under test ignores errors
    }
    const blocked = r.takeBlocked();
    expect(blocked).toEqual([expect.any(UnverifiedOptionsError)]);
    expect(r.takeBlocked()).toEqual([]);
    // They make the test fail, with the first block's message.
    const failure = blockedFailure(blocked)!;
    expect(failure.name).toBe('UnverifiedError');
    expect(failure.message).toMatch(/^webext-replica blocked a call during this test, even if the code caught the error\. A test that expects this can call replica\.takeBlocked\(\)\. The error:\nchrome\.windows\.create is verified/);
    expect(blockedFailure([])).toBeUndefined();
  });

  test("the plugin's replica: a test that expects a block takes it", async () => {
    await expect(async () => chrome.i18n.detectLanguage('bonjour')).rejects.toThrow(UnsupportedError);
    expect(replica.takeBlocked()).toHaveLength(1);
  });
});

test('opt-in names are distinct within every verified function', () => {
  const verified = parseSpec().filter((row) => row.status === 'verified').map((row) => row.behavior);
  for (const behavior of verified) {
    const f = functionSchema(behavior);
    if (!f) continue;
    const names = new Map<string, string>();
    for (const o of declaredOptions(f)) {
      const name = shortName(f, o);
      expect(names.get(name), `${behavior}: ${o} and ${names.get(name)} are both ${name}`).toBeUndefined();
      names.set(name, o);
    }
  }
  // alarms.create has a parameter called name: the property keeps its parameter's name.
  const alarms = functionSchema('alarms.create')!;
  expect([shortName(alarms, 'name'), shortName(alarms, 'alarmInfo.name'), shortName(alarms, 'alarmInfo.when')]).toEqual(['name', 'alarmInfo.name', 'when']);
});

import { defineCase } from '../../harness/case.js';

/**
 * An array where several APIs take an object: is the refusal the bindings' shared argument check
 * (src/fake/schema.ts), or each API's own? declarativeNetRequest/get-rules-filter measures it for
 * an optional filter. Here: required and optional parameters, named types, a choice with an
 * object in it, objects that allow any property, and arrays inside an argument.
 */
export default defineCase('runtime/array-as-object', async (chrome, t) => {
  const c = chrome as any;
  await t.quiet(() => chrome.storage.local.clear());

  for (const list of [[], [1]]) {
    // A whole parameter: required, a named type, optional, after a skipped optional one, a choice.
    await t.attempt(() => c.tabs.query(list));
    await t.attempt(() => c.permissions.contains(list));
    await t.attempt(() => c.windows.getAll(list));
    await t.attempt(() => c.alarms.create(list));
    await t.attempt(() => c.alarms.create('name', list));
    await t.attempt(() => c.bookmarks.search(list));
    // An object that allows any property.
    await t.attempt(() => c.storage.local.set(list));
    await chrome.storage.local.get();
    await t.quiet(() => chrome.storage.local.clear());

    // Inside an argument: a named type, one that allows any property, an item of a list.
    const url = 'http://array.test/';
    await t.attempt(() => c.cookies.getAll({ url, partitionKey: list }));
    await t.attempt(() => c.declarativeNetRequest.testMatchOutcome({ url, type: 'main_frame', responseHeaders: list }));
    await t.attempt(() => c.scripting.getRegisteredContentScripts({ ids: list }));
    await t.attempt(() => c.scripting.registerContentScripts([list]));
    await t.attempt(() => c.declarativeNetRequest.updateSessionRules({ addRules: [{ id: 1, action: list, condition: {} }] }));
  }
  await chrome.alarms.getAll();
});

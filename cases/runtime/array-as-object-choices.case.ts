import { defineCase } from '../../harness/case.js';

/**
 * runtime/array-as-object, for the calls where an array could still be taken for one of several
 * types: storage.get's keys (a string, a list of strings or an object of defaults) with a list
 * that isn't all strings, setIcon's path and imageData (one image or an object of sizes), and
 * a native message, an object that allows any property.
 */
export default defineCase('runtime/array-as-object-choices', async (chrome, t) => {
  const c = chrome as any;
  await t.quiet(() => chrome.storage.local.clear());
  await chrome.storage.local.set({ a: 1 });
  for (const keys of [['a', undefined], ['a', null], ['a', 1], [1], [['a']]]) {
    await t.attempt(() => c.storage.local.get(keys));
  }
  await t.quiet(() => chrome.storage.local.clear());

  await t.attempt(() => c.action.setIcon({ path: ['icon.png'] }));
  await t.attempt(() => c.action.setIcon({ path: [] }));
  await t.attempt(() => c.action.setIcon({ imageData: [] }));

  await t.attempt(() => c.runtime.sendNativeMessage('com.example.none', [1]));
  await t.attempt(() => c.runtime.sendNativeMessage('com.example.none', []));
});

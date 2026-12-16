import { defineCase } from '../../harness/case.js';

/** Argument validation messages from Chrome's bindings layer. */
export default defineCase('tabs/validation', async (chrome, t) => {
  const c = chrome as any;
  await t.attempt(() => c.tabs.query({ bogus: 1 }));
  await t.attempt(() => c.tabs.query({ status: 'nope' }));
  await t.attempt(() => c.tabs.query({ windowType: 'nope' }));
  // A non-string for a property declared as a named enum (TabStatus, WindowType), and for
  // items of an array of one (windows.QueryOptions.windowTypes).
  await t.attempt(() => c.tabs.query({ status: 1 }));
  await t.attempt(() => c.tabs.query({ windowType: {} }));
  await t.attempt(() => c.windows.getAll({ windowTypes: [1] }));
  await t.attempt(() => c.windows.getAll({ windowTypes: ['normal', true] }));
  await t.attempt(() => c.windows.getAll({ windowTypes: ['nope'] }));
  await t.attempt(() => c.windows.create({ type: 1 }));
  await t.attempt(() => c.tabs.query({ active: 'yes' }));
  await t.attempt(() => c.tabs.query({ index: 1.5 }));
  await t.attempt(() => c.tabs.query({ index: -1 }));
  await t.attempt(() => c.tabs.query({ url: 5 }));
  await t.attempt(() => c.tabs.query({ url: ['*://*/*', 5] }));
  await t.attempt(() => c.tabs.query('x'));
  await t.attempt(() => c.tabs.query());
  await t.attempt(() => c.tabs.query({}, 'notfn'));
  await t.attempt(() => c.tabs.move('x', { index: 0 }));
  await t.attempt(() => c.tabs.move([1, 'x'], { index: 0 }));
  await t.attempt(() => c.tabs.move(-5, { index: 0 }));
  await t.attempt(() => c.tabs.create({ index: 1.5 }));
  await t.attempt(() => c.tabs.create({ url: 7 }));
  await t.attempt(() => c.tabs.create({ windowId: null, url: null, active: null, index: -3 }));
  await t.attempt(() => c.tabs.update({ active: 'yes' }));
  await t.attempt(() => c.tabs.update(1, 2, 3));
  await t.attempt(() => c.tabs.get());
  await t.attempt(() => c.tabs.get(1.5));
  await t.attempt(() => c.tabs.remove([]));
  await t.attempt(() => c.tabs.highlight({ tabs: [] }));
  await t.attempt(() => c.windows.get('x'));
  await t.attempt(() => c.windows.create({ type: 'bogus' }));
  await t.attempt(() => c.windows.create({ state: 'maximized', width: 10 }));
  await t.attempt(() => c.storage.local.get(5));
  await t.attempt(() => c.storage.local.set('x'));
  await t.attempt(() => c.storage.local.set());
  await t.attempt(() => c.storage.local.remove(5));
  await t.attempt(() => c.storage.local.remove(['a', 5]));
  await t.attempt(() => c.runtime.getURL(5));
});

import { defineCase } from '../../harness/case.js';

/** contextMenus.create/update/remove/removeAll and their errors (clicks need a user). */
export default defineCase('contextMenus/items', async (chrome, t) => {
  const c = chrome as any;
  await t.quiet(() => chrome.contextMenus.removeAll());
  t.record('create returns', chrome.contextMenus.create({ id: 'root', title: 'Root', contexts: ['all' as any] }));
  await t.wait(100);
  chrome.contextMenus.create({ id: 'child', parentId: 'root', title: 'Child %s', contexts: ['selection' as any] });
  chrome.contextMenus.create({ id: 'sep', parentId: 'root', type: 'separator' as any });
  chrome.contextMenus.create({ id: 'check', title: 'Check', type: 'checkbox' as any, checked: true });
  await t.wait(100);
  t.record('lastError after creates', chrome.runtime.lastError?.message ?? null);
  // Errors from create arrive through the callback's runtime.lastError.
  const viaCallback = (props: object) =>
    t.quiet(() => new Promise((resolve) => c.contextMenus.create(props, () => resolve(chrome.runtime.lastError?.message ?? null))));
  t.record('duplicate id', await viaCallback({ id: 'root', title: 'Again' }));
  t.record('missing parent', await viaCallback({ id: 'orphan', parentId: 'nope', title: 'x' }));
  t.record('no id', await viaCallback({ title: 'no id' }).catch((e: Error) => e.message));
  await chrome.contextMenus.update('child', { title: 'Renamed', enabled: false });
  await t.attempt(() => chrome.contextMenus.update('nope', { title: 'x' }));
  await chrome.contextMenus.remove('child');
  await t.attempt(() => chrome.contextMenus.remove('child'));
  await t.attempt(() => c.contextMenus.create({ id: 'bad', title: 'x', contexts: ['nope'] }));
  await t.attempt(() => c.contextMenus.create({ id: 'click', title: 'x', onclick: () => 1 }));
  await chrome.contextMenus.removeAll();
  await t.attempt(() => chrome.contextMenus.remove('root'));
  t.record('ACTION_MENU_TOP_LEVEL_LIMIT', chrome.contextMenus.ACTION_MENU_TOP_LEVEL_LIMIT);
}, { covers: ['contextMenus.create'] });

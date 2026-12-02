import { defineCase } from '../../harness/case.js';

/** Invalid `documentUrlPatterns` and `targetUrlPatterns` on create and update, and what the failed call leaves behind. */
export default defineCase('contextMenus/patterns', async (chrome, t) => {
  const c = chrome as any;
  await t.quiet(() => chrome.contextMenus.removeAll());
  // Errors from create arrive through the callback's runtime.lastError.
  const viaCallback = (props: object) =>
    t.quiet(() => new Promise((resolve) => c.contextMenus.create(props, () => resolve(chrome.runtime.lastError?.message ?? null))));
  t.record('create: invalid document pattern', await viaCallback({ id: 'bad-doc', title: 'x', documentUrlPatterns: ['nope'] }));
  t.record('create: invalid target pattern', await viaCallback({ id: 'bad-target', title: 'x', targetUrlPatterns: ['http://ok.test/*', 'http://'] }));
  t.record('create: both invalid', await viaCallback({ id: 'bad-both', title: 'x', documentUrlPatterns: ['one'], targetUrlPatterns: ['two'] }));
  t.record('create: valid patterns', await viaCallback({ id: 'ok', title: 'x', documentUrlPatterns: ['<all_urls>', '*://*/*', 'file:///*'], targetUrlPatterns: ['https://*.ok.test/a*'] }));
  // Which error wins when the id is taken or the parent is missing as well?
  t.record('create: duplicate id and invalid pattern', await viaCallback({ id: 'ok', title: 'x', documentUrlPatterns: ['nope'] }));
  t.record('create: missing parent and invalid pattern', await viaCallback({ id: 'orphan', parentId: 'gone', title: 'x', targetUrlPatterns: ['nope'] }));
  // Was an item with an invalid pattern created anyway?
  await t.attempt(() => chrome.contextMenus.update('bad-doc', {}));
  await t.attempt(() => chrome.contextMenus.update('bad-target', {}));
  await t.attempt(() => chrome.contextMenus.update('ok', { documentUrlPatterns: ['nope'] }));
  await t.attempt(() => chrome.contextMenus.update('ok', { targetUrlPatterns: ['chrome://*'] }));
  await t.attempt(() => chrome.contextMenus.update('ok', { documentUrlPatterns: ['one'], targetUrlPatterns: ['two'] }));
  await t.attempt(() => chrome.contextMenus.update('ok', { documentUrlPatterns: ['http://*/*'], targetUrlPatterns: ['*://*/*'] }));
  // Does a failed update apply its other properties? The parent only changes if it does:
  // the item then has a child and can't be removed without removing 'child' too.
  chrome.contextMenus.create({ id: 'parent', title: 'p' });
  chrome.contextMenus.create({ id: 'child', title: 'c' });
  await t.attempt(() => chrome.contextMenus.update('child', { parentId: 'parent', documentUrlPatterns: ['nope'] }));
  await chrome.contextMenus.remove('parent');
  await t.attempt(() => chrome.contextMenus.remove('child'));
  // And a valid document pattern next to an invalid target pattern? If it is applied, the
  // item is no longer offered on this page.
  await chrome.contextMenus.removeAll();
  await t.createWindow({ host: 'menu.test' });
  const clicked: unknown[] = [];
  chrome.contextMenus.onClicked.addListener((info) => void clicked.push(info.menuItemId));
  chrome.contextMenus.create({ id: 'zebra', title: 'Zebra replica' });
  await t.attempt(() => chrome.contextMenus.update('zebra', { documentUrlPatterns: ['http://other.test/*'], targetUrlPatterns: ['nope'] }));
  await t.wait(200);
  await t.host({ op: 'contextMenu', keys: ['z', 'Escape'] });
  t.record('clicked after the failed update', clicked.splice(0));
  await chrome.contextMenus.update('zebra', { documentUrlPatterns: [] });
  await t.wait(200);
  await t.host({ op: 'contextMenu', keys: ['z', 'Escape'] });
  t.record('clicked without the document pattern', clicked.splice(0));
  await t.quiet(() => chrome.contextMenus.removeAll());
});

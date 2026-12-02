import { defineCase } from '../../harness/case.js';

/**
 * A right-click on a link: the "link" context, `targetUrlPatterns` (the link's URL) and
 * `documentUrlPatterns` (still the page's URL), set by create and by update.
 */
export default defineCase('contextMenus/link', async (chrome, t) => {
  await t.quiet(() => chrome.contextMenus.removeAll());
  await t.createWindow({ host: 'menu.test' });
  const link = 'http://link.test/a';
  const clicked: unknown[] = [];
  chrome.contextMenus.onClicked.addListener((info) => void clicked.push(info.menuItemId));
  t.listen(chrome.contextMenus.onClicked);
  const rightClick = async (label: string, on: 'link' | 'page' = 'link') => {
    await t.wait(200);
    await t.host({ op: 'contextMenu', keys: ['z', 'Escape'], ...(on === 'link' ? { link } : {}) });
    t.record(label, clicked.splice(0));
  };
  const create = (props: object) => chrome.contextMenus.create({ title: 'Zebra replica', ...props } as chrome.contextMenus.CreateProperties);
  const update = (id: string, props: object) => chrome.contextMenus.update(id, props as Parameters<typeof chrome.contextMenus.update>[1]);

  create({ id: 'link', contexts: ['link'] });
  await rightClick('link item, on a link');
  await rightClick('link item, on the page', 'page');
  await update('link', { contexts: ['page'] });
  await rightClick('updated to a page item, on a link');
  await rightClick('updated to a page item, on the page', 'page');
  await update('link', { contexts: ['page', 'link'] });
  await rightClick('updated to page and link, on a link');
  await chrome.contextMenus.remove('link');

  create({ id: 'default' });
  await rightClick('default contexts, on a link');
  await chrome.contextMenus.remove('default');

  create({ id: 'all', contexts: ['all'] });
  await rightClick('all contexts, on a link');
  await chrome.contextMenus.remove('all');

  create({ id: 'target', contexts: ['link'], targetUrlPatterns: ['http://link.test/*'] });
  await rightClick('created for this link');
  await update('target', { targetUrlPatterns: ['http://other.test/*'] });
  await rightClick('updated to another link');
  await update('target', { targetUrlPatterns: [] });
  await rightClick('updated to no target patterns');
  await chrome.contextMenus.remove('target');

  create({ id: 'target-other', contexts: ['all'], targetUrlPatterns: ['http://menu.test/*'] });
  await rightClick('created for links to the page URL');
  await rightClick('the same item, on the page', 'page');
  await update('target-other', { targetUrlPatterns: ['http://other.test/*', 'http://link.test/a'] });
  await rightClick('updated to include this link');
  await chrome.contextMenus.remove('target-other');

  // documentUrlPatterns are about the page the link is on, not where it goes.
  create({ id: 'doc', contexts: ['link'], documentUrlPatterns: ['http://link.test/*'] });
  await rightClick('document pattern matches the link only');
  await update('doc', { documentUrlPatterns: ['http://menu.test/*'], targetUrlPatterns: ['http://link.test/*'] });
  await rightClick('document and target patterns both match');
  await update('doc', { documentUrlPatterns: ['http://other.test/*'] });
  await rightClick('target pattern matches, document pattern does not');
  await t.quiet(() => chrome.contextMenus.removeAll());
}, { covers: ['contextMenus.create', 'contextMenus.update', 'contextMenus.onClicked'] });

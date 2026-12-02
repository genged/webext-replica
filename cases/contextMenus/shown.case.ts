import { defineCase } from '../../harness/case.js';

/**
 * Which items a right-click on a page offers: `enabled`, `visible` and `documentUrlPatterns`,
 * set by create and by update. One item exists at a time (Chrome puts several under one
 * submenu); 'z' picks it if the menu offers it, and what onClicked got since the last
 * right-click is recorded.
 */
export default defineCase('contextMenus/shown', async (chrome, t) => {
  await t.quiet(() => chrome.contextMenus.removeAll());
  await t.createWindow({ host: 'menu.test' });
  const clicked: unknown[] = [];
  chrome.contextMenus.onClicked.addListener((info) => void clicked.push(info.menuItemId));
  const rightClick = async (label: string) => {
    await t.wait(200);
    await t.host({ op: 'contextMenu', keys: ['z', 'Escape'] });
    t.record(label, clicked.splice(0));
  };
  const create = (props: object) => chrome.contextMenus.create({ title: 'Zebra replica', ...props } as chrome.contextMenus.CreateProperties);

  create({ id: 'enabled', enabled: false });
  await rightClick('created disabled');
  await chrome.contextMenus.update('enabled', { enabled: true });
  await rightClick('updated to enabled');
  await chrome.contextMenus.update('enabled', { enabled: false });
  await rightClick('updated to disabled');
  await chrome.contextMenus.remove('enabled');

  create({ id: 'visible', visible: false });
  await rightClick('created hidden');
  await chrome.contextMenus.update('visible', { visible: true });
  await rightClick('updated to visible');
  await chrome.contextMenus.update('visible', { visible: false });
  await rightClick('updated to hidden');
  await chrome.contextMenus.remove('visible');

  create({ id: 'doc', documentUrlPatterns: ['http://menu.test/*'] });
  await rightClick('created for this page');
  await chrome.contextMenus.update('doc', { documentUrlPatterns: ['http://other.test/*'] });
  await rightClick('updated to another page');
  await chrome.contextMenus.update('doc', { documentUrlPatterns: [] });
  await rightClick('updated to no patterns');
  await chrome.contextMenus.remove('doc');

  create({ id: 'doc-other', documentUrlPatterns: ['http://other.test/*', 'http://third.test/*'] });
  await rightClick('created for other pages');
  await chrome.contextMenus.update('doc-other', { documentUrlPatterns: ['http://other.test/*', '*://menu.test/*'] });
  await rightClick('updated to include this page');
  await chrome.contextMenus.remove('doc-other');

  // targetUrlPatterns are about a link or media; a click on the page itself has neither.
  create({ id: 'target', targetUrlPatterns: ['http://other.test/*'] });
  await rightClick('created with a target pattern, clicked on the page');
  await chrome.contextMenus.update('target', { targetUrlPatterns: ['http://third.test/*'] });
  await rightClick('updated target pattern, clicked on the page');
  await t.quiet(() => chrome.contextMenus.removeAll());
}, { covers: ['contextMenus.create', 'contextMenus.update', 'contextMenus.onClicked'] });

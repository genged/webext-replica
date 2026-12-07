import { defineCase } from '../../harness/case.js';
import { targets } from './targets.js';

/** Which contexts a right-click on the extension's (pinned) toolbar button and on a tab shows, and what onClicked gets. */
export default defineCase('contextMenus/targets-ui', async (chrome, t) => {
  await t.quiet(() => chrome.contextMenus.removeAll());
  await t.host({ op: 'pinAction', pinned: true });
  await t.createWindow({ host: 'menu.test' });
  const m = targets(chrome, t);
  await m.each([
    { label: 'the toolbar button', on: { kind: 'action' } },
    { label: 'a tab', on: { kind: 'tab' } },
  ]);
  // documentUrlPatterns and targetUrlPatterns against the active tab's URL.
  const action = { label: 'the toolbar button', on: { kind: 'action' } } as const;
  const tab = { label: 'a tab', on: { kind: 'tab' } } as const;
  await m.item('document pattern for the tab', { contexts: ['action'], documentUrlPatterns: ['http://menu.test/*'] }, action);
  await m.item('document pattern for another URL', { contexts: ['action'], documentUrlPatterns: ['http://other.test/*'] }, action);
  await m.item('target pattern for another URL', { contexts: ['action'], targetUrlPatterns: ['http://other.test/*'] }, action);
  await m.item('document pattern for the tab', { contexts: ['tab'], documentUrlPatterns: ['http://menu.test/*'] }, tab);
  await m.item('document pattern for another URL', { contexts: ['tab'], documentUrlPatterns: ['http://other.test/*'] }, tab);
  await m.item('target pattern for another URL', { contexts: ['tab'], targetUrlPatterns: ['http://other.test/*'] }, tab);
  await t.host({ op: 'pinAction', pinned: false });
  await t.quiet(() => chrome.contextMenus.removeAll());
}, { covers: ['contextMenus.create', 'contextMenus.onClicked'] });

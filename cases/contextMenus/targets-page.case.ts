import { defineCase } from '../../harness/case.js';
import { targets } from './targets.js';

/** Which contexts a right-click on a page, a link, selected text and a text field shows, and what onClicked gets. */
export default defineCase('contextMenus/targets-page', async (chrome, t) => {
  await t.quiet(() => chrome.contextMenus.removeAll());
  await t.createWindow({ host: 'menu.test' });
  const m = targets(chrome, t);
  await m.each([
    { label: 'the page' },
    { label: 'a link', link: 'http://link.test/a' },
    { label: 'selected text', on: { kind: 'selection', text: 'Selected words' } },
    { label: 'a text field', on: { kind: 'editable' } },
  ]);
  await t.quiet(() => chrome.contextMenus.removeAll());
}, { covers: ['contextMenus.create', 'contextMenus.onClicked'] });

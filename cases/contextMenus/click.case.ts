import { defineCase } from '../../harness/case.js';

/** contextMenus.onClicked when the user right-clicks a page and picks the extension's item. */
export default defineCase('contextMenus/click', async (chrome, t) => {
  await t.quiet(() => chrome.contextMenus.removeAll());
  const win = await t.createWindow({ host: 'menu.test' });
  chrome.contextMenus.create({ id: 'zebra', title: 'Zebra replica', contexts: ['page' as any] });
  await t.wait(200);
  t.listen(chrome.contextMenus.onClicked);
  await t.host({ op: 'contextMenu', keys: ['z', 'Return'] });
  await t.quiet(() => chrome.contextMenus.removeAll());
  void win;
}, { covers: ['contextMenus.onClicked'] });

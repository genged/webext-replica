import { defineCase } from '../../harness/case.js';
import { scenarios, submenu, type Item } from './submenu.js';

/**
 * Which radio item is checked after a move (update's parentId) takes a checked one out of
 * its run and into another. A click changes what it
 * reveals, so each scenario is built once per item it asks about (submenu.ts: scenarios).
 */
export default defineCase('contextMenus/radio-moves', async (chrome, t) => {
  await t.quiet(() => chrome.contextMenus.removeAll());
  await t.createWindow({ host: 'menu.test' });
  const m = submenu(chrome, t);
  const scenario = scenarios(m);
  const radio = { type: 'radio' };

  // A checked radio item moved to the end of another submenu whose run has one checked.
  for (const probe of ['Fern', 'Gorse', 'Quince']) {
    const from = scenario([['p', 'Pine', radio], ['q', 'Quince', { type: 'radio', checked: true }]]);
    const to = scenario([['f', 'Fern', { type: 'radio', checked: true }], ['g', 'Gorse', radio]]);
    await m.update(from.at('q'), { parentId: to.id });
    if (probe === 'Quince') await m.pick('moved in checked, then Quince', to.key, 'q');
    else await m.pick(`moved in checked, then ${probe}`, to.key, probe[0].toLowerCase());
  }
  {
    const from = scenario([['p', 'Pine', radio], ['q', 'Quince', { type: 'radio', checked: true }]]);
    const to = scenario([['f', 'Fern', radio]]);
    await m.update(from.at('q'), { parentId: to.id });
    await m.pick('checked item moved out, then Pine', from.key, 'p');
  }
  await t.quiet(() => chrome.contextMenus.removeAll());
}, { covers: ['contextMenus.create', 'contextMenus.update', 'contextMenus.onClicked'] });

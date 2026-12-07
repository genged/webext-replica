import { defineCase } from '../../harness/case.js';
import { scenarios, submenu, type Item } from './submenu.js';

/**
 * Which radio item of a run is checked after updates that change runs: a type change that
 * splits or joins runs, one that brings a second checked item in, and a remove (moves:
 * contextMenus/radio-moves). A click changes what it reveals, so each scenario is built once
 * per item it asks about (submenu.ts: scenarios).
 */
export default defineCase('contextMenus/radio-runs', async (chrome, t) => {
  await t.quiet(() => chrome.contextMenus.removeAll());
  await t.createWindow({ host: 'menu.test' });
  const m = submenu(chrome, t);
  const scenario = scenarios(m);
  const radio = { type: 'radio' };

  // A run of four, the second checked; the second made normal: the runs either side have none checked.
  const split: Item[] = [['b', 'Bay', radio], ['c', 'Cumin', { type: 'radio', checked: true }], ['d', 'Dill', radio], ['e', 'Elm', radio]];
  for (const probe of ['Bay', 'Dill', 'Elm']) {
    const s = scenario(split);
    await m.update(s.at('c'), { type: 'normal' });
    await m.pick(`split, then ${probe}`, s.key, probe[0].toLowerCase());
  }
  // After the split, which updates of the item that has none checked fix its run?
  for (const [label, props] of [['title', { title: 'Elder' }], ['checked false', { checked: false }], ['type radio again', { type: 'radio' }], ['checked true', { checked: true }]] as const) {
    const s = scenario(split);
    await m.update(s.at('c'), { type: 'normal' });
    await m.update(s.at('e'), props);
    await m.pick(`split, then Elm updated (${label}), then Dill`, s.key, 'd');
  }
  // After the split, does a change that checks the first run, a remove, or a new run, check the second run's first item?
  {
    const s = scenario(split);
    await m.update(s.at('c'), { type: 'normal' });
    await m.update(s.at('b'), { checked: true });
    await m.pick('split, then Bay updated checked, then Dill', s.key, 'd');
  }
  {
    const s = scenario(split);
    await m.update(s.at('c'), { type: 'normal' });
    await chrome.contextMenus.remove(s.at('b'));
    await m.pick('split, then Bay removed, then Dill', s.key, 'd');
  }
  {
    const s = scenario(split);
    await m.update(s.at('c'), { type: 'normal' });
    m.create({ id: s.at('g'), parentId: s.id, title: 'Gorse' });
    m.create({ id: s.at('h'), parentId: s.id, title: 'Hazel', type: 'radio' });
    await m.pick('split, then a new run created after, then Bay', s.key, 'b');
  }
  {
    const s = scenario(split);
    await m.update(s.at('c'), { type: 'normal' });
    await m.update(s.at('e'), { type: 'checkbox' });
    await m.pick('split, then Elm made a checkbox, then Dill', s.key, 'd');
  }
  // The only checked item updated unchecked: which one is checked?
  for (const probe of ['Bay', 'Cumin']) {
    const s = scenario([['b', 'Bay', radio], ['c', 'Cumin', { type: 'radio', checked: true }], ['d', 'Dill', radio]]);
    await m.update(s.at('c'), { checked: false });
    await m.pick(`the checked one updated unchecked, then ${probe}`, s.key, probe[0].toLowerCase());
  }
  // A checked checkbox between two runs, each with one checked, made a radio item.
  const join: Item[] = [['b', 'Bay', { type: 'radio', checked: true }], ['c', 'Cumin', { type: 'checkbox', checked: true }], ['d', 'Dill', { type: 'radio', checked: true }]];
  for (const probe of ['Bay', 'Cumin', 'Dill']) {
    const s = scenario(join);
    await m.update(s.at('c'), { type: 'radio' });
    await m.pick(`checked checkbox joins two runs, then ${probe}`, s.key, probe[0].toLowerCase());
  }
  // The same with the checkbox unchecked.
  for (const probe of ['Bay', 'Dill']) {
    const s = scenario(join.map(([id, title, props]) => [id, title, id === 'c' ? { type: 'checkbox' } : props]));
    await m.update(s.at('c'), { type: 'radio' });
    await m.pick(`unchecked checkbox joins two runs, then ${probe}`, s.key, probe[0].toLowerCase());
  }
  // The checked item removed: the next one?
  {
    const s = scenario([['b', 'Bay', { type: 'radio', checked: true }], ['c', 'Cumin', radio], ['d', 'Dill', radio]]);
    await chrome.contextMenus.remove(s.at('b'));
    await m.pick('first and checked removed, then Cumin', s.key, 'c');
  }
  await t.quiet(() => chrome.contextMenus.removeAll());
}, { covers: ['contextMenus.create', 'contextMenus.update', 'contextMenus.onClicked'] });
